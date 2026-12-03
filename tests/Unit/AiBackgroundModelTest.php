<?php

namespace Tests\Unit;

use App\Module\AiEmployee\BackgroundModel;
use App\Module\AiEmployee\DooAi;
use App\Module\AiEmployee\QuotaAlert;
use Carbon\Carbon;
use Tests\TestCase;

class AiBackgroundModelTest extends TestCase
{
    private const GATEWAY = [
        ['id' => 'doo-pro', 'display_name' => 'Doo Pro', 'capabilities' => ['chat', 'vision', 'tools'], 'price_tier' => 'high'],
        ['id' => 'doo-lite', 'capabilities' => ['chat'], 'price_tier' => 'low'],
        ['id' => 'doo-whisper', 'capabilities' => ['audio_transcribe'], 'price_tier' => 'medium'],
        ['id' => 'doo-embed', 'capabilities' => ['embedding'], 'price_tier' => 'free'],
    ];

    private function dooai(array $merge = []): array
    {
        return array_merge([
            'dooai_key' => 'k',
            'dooai_base_url' => 'https://gw.example/v1',
            'dooai_models' => 'doo-pro',
            'dooai_model' => 'doo-pro',
        ], $merge);
    }

    private function gateway(array $items = self::GATEWAY): array
    {
        return DooAi::parseModels($items);
    }

    public function test_parse_models_maps_tier_and_label(): void
    {
        $models = $this->gateway();
        $this->assertSame(['id' => 'doo-pro', 'label' => 'Doo Pro', 'capabilities' => ['chat', 'vision', 'tools'], 'tier' => 3], $models[0]);
        $this->assertSame('doo-lite', $models[1]['label']);
        $this->assertSame(1, $models[1]['tier']);
    }

    public function test_auto_prefers_cheapest_dooai_by_capability(): void
    {
        $setting = $this->dooai(['openai_key' => 'k', 'openai_models' => 'gpt-a', 'openai_model' => 'gpt-a']);
        $gateway = $this->gateway();
        $this->assertSame(['type' => 'dooai', 'name' => 'doo-lite'], BackgroundModel::auto('text', $setting, $gateway));
        $this->assertSame(['type' => 'dooai', 'name' => 'doo-lite'], BackgroundModel::auto('translate', $setting, $gateway));
        $this->assertSame(['type' => 'dooai', 'name' => 'doo-whisper'], BackgroundModel::auto('voice', $setting, $gateway));
    }

    public function test_voice_falls_back_to_openai_without_gateway_transcriber(): void
    {
        $setting = $this->dooai(['openai_key' => 'k']);
        $gateway = $this->gateway(array_slice(self::GATEWAY, 0, 2));
        $this->assertSame(['type' => 'openai', 'name' => 'gpt-4o-mini-transcribe'], BackgroundModel::auto('voice', $setting, $gateway));
        $this->assertNull(BackgroundModel::auto('voice', $this->dooai(), $gateway));
    }

    public function test_text_uses_dooai_default_when_gateway_unreachable(): void
    {
        $this->assertSame(['type' => 'dooai', 'name' => 'doo-pro'], BackgroundModel::auto('text', $this->dooai(), []));
    }

    public function test_without_dooai_vendors_go_cheap_first(): void
    {
        $setting = [
            'openai_key' => 'k', 'openai_models' => 'gpt-a', 'openai_model' => 'gpt-a',
            'deepseek_key' => 'k', 'deepseek_base_url' => 'https://ds.example', 'deepseek_model' => 'deepseek-chat',
            'claude_key' => 'k', 'claude_model' => 'claude-a',
        ];
        $this->assertSame(['type' => 'deepseek', 'name' => 'deepseek-chat'], BackgroundModel::auto('text', $setting, []));
        unset($setting['deepseek_base_url']);
        $this->assertSame(['type' => 'openai', 'name' => 'gpt-a'], BackgroundModel::auto('text', $setting, []));
    }

    public function test_choice_applies_and_falls_back_when_source_disabled(): void
    {
        $setting = $this->dooai(['openai_key' => 'k', 'openai_models' => 'gpt-a', 'openai_model' => 'gpt-a']);
        $gateway = $this->gateway();
        $choice = ['type' => 'openai', 'name' => 'gpt-a'];
        $this->assertSame($choice, BackgroundModel::pick('text', $setting, $choice, $gateway));
        $setting['openai_key'] = '';
        $this->assertSame(['type' => 'dooai', 'name' => 'doo-lite'], BackgroundModel::pick('text', $setting, $choice, $gateway));
    }

    public function test_voice_options_only_list_transcribers(): void
    {
        $options = BackgroundModel::options('voice', $this->dooai(['openai_key' => 'k']), $this->gateway());
        $this->assertSame(
            ['dooai/doo-whisper', 'openai/gpt-4o-mini-transcribe', 'openai/gpt-4o-transcribe', 'openai/whisper-1'],
            array_map(fn($option) => $option['type'] . '/' . $option['name'], $options)
        );
    }

    public function test_quota_from_response(): void
    {
        $quota = DooAi::quotaFromResponse([
            'X-DooAI-Quota-Remaining' => '0.15',
            'X-DooAI-Quota-Bucket' => 'weekly',
            'X-DooAI-Quota-Reset-At' => '2026-11-30T00:00:00Z',
        ], 200);
        $this->assertSame(['remaining' => 0.15, 'bucket' => 'weekly', 'reset_at' => '2026-11-30T00:00:00Z', 'exhausted' => false], $quota);
        $this->assertNull(DooAi::quotaFromResponse(['Content-Type' => 'application/json'], 200));
        $this->assertTrue(DooAi::quotaFromResponse([], 402)['exhausted']);
    }

    public function test_quota_level(): void
    {
        $this->assertNull(QuotaAlert::level(null));
        $this->assertNull(QuotaAlert::level(['remaining' => 0.5]));
        $this->assertSame('low', QuotaAlert::level(['remaining' => 0.2]));
        $this->assertSame('empty', QuotaAlert::level(['remaining' => 0.0]));
        $this->assertSame('empty', QuotaAlert::level(['remaining' => null, 'exhausted' => true]));
    }

    public function test_quota_claim_once_per_cycle(): void
    {
        $reset = Carbon::now()->addHours(3)->startOfMinute();
        $this->assertTrue(QuotaAlert::claim('low', 'rolling_5h', $reset));
        $this->assertFalse(QuotaAlert::claim('low', 'rolling_5h', $reset));
        $this->assertTrue(QuotaAlert::claim('empty', 'rolling_5h', $reset));
        $this->assertFalse(QuotaAlert::claim('empty', 'rolling_5h', $reset));

        $next = $reset->copy()->addHours(5);
        $this->assertTrue(QuotaAlert::claim('empty', 'rolling_5h', $next));
        $this->assertFalse(QuotaAlert::claim('low', 'rolling_5h', $next), '用完之后同周期不再补发快用完');
        $this->assertTrue(QuotaAlert::claim('low', 'weekly', $reset), '不同的桶各自去重');
    }
}
