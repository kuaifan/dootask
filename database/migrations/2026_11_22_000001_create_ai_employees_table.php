<?php

use App\Module\Base;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * AI 员工：建表，并把原来的 AI 机器人转成员工
 *
 * - Doo AI 机器人改名为 AI 助手；已填 Key 的服务商机器人各转成一个员工；未填 Key 的不生成
 * - 只改 AI 助手的名称和停用状态：账号、私聊、群成员身份、聊天记录一概不动
 * - 可以重复执行：已经是员工的不再处理
 * - 不建账号（全新安装时 users 还是空的，建了会让初始管理员建不出来），缺 AI 助手时由业务层补建
 */
class CreateAiEmployeesTable extends Migration
{
    private const ASSISTANT_VENDOR = 'dooai';
    private const ASSISTANT_NAME = 'AI 助手';
    private const ASSISTANT_INTRO = '每个人的默认助手：问答、建任务、写汇报、找文件、带路。';
    private const SKILLS = ['help', 'task', 'message', 'report', 'file', 'follow_up', 'mcp:*'];
    private const VENDORS = ['openai', 'claude', 'deepseek', 'gemini', 'grok', 'ollama', 'zhipu', 'qianwen', 'wenxin'];

    public function up(): void
    {
        if (!Schema::hasTable('ai_employees')) {
            Schema::create('ai_employees', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->bigInteger('userid')->unique()->comment('机器人账号 ID（名称、头像以账号为准）');
                $table->string('preset', 30)->default('')->comment('预设：assistant、project，空为自建或转来的');
                $table->string('intro', 255)->default('')->comment('简介');
                $table->text('skills')->comment('启用的技能 key 列表');
                $table->text('model')->comment('模型：默认模型和可切换范围');
                $table->text('scope')->comment('工作范围：谁能用、能否被 @');
                $table->integer('run_limit')->default(0)->comment('每人每天运行次数上限，0 为不限');
                $table->mediumText('instructions')->nullable()->comment('补充说明');
                $table->tinyInteger('status')->default(1)->comment('1 启用，0 停用');
                $table->timestamps();
            });
        }

        $setting = $this->aibotSetting();
        $this->convertAssistant($setting);
        foreach (self::VENDORS as $vendor) {
            if ($this->enabled($setting, $vendor)) {
                $this->convertVendor($setting, $vendor);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_employees');
    }

    private function convertAssistant(array $setting): void
    {
        $bot = $this->botWithoutEmployee(self::ASSISTANT_VENDOR);
        if (!$bot) {
            return;
        }
        DB::transaction(function () use ($bot, $setting) {
            DB::table('users')->where('userid', $bot->userid)->update([
                'nickname' => self::ASSISTANT_NAME,
                'az' => Base::getFirstCharter(self::ASSISTANT_NAME),
                'pinyin' => Base::cn2pinyin(self::ASSISTANT_NAME),
                'disable_at' => null, // AI 助手不能停用
            ]);
            $this->insert($bot, $setting, self::ASSISTANT_VENDOR, 'assistant', self::ASSISTANT_INTRO, 1);
        });
    }

    private function convertVendor(array $setting, string $vendor): void
    {
        $bot = $this->botWithoutEmployee($vendor);
        if (!$bot) {
            return;
        }
        $intro = mb_substr("由原 {$bot->nickname} 机器人转来，聊天记录都在。", 0, 255);
        $this->insert($bot, $setting, $vendor, '', $intro, $bot->disable_at ? 0 : 1);
    }

    private function insert(object $bot, array $setting, string $vendor, string $preset, string $intro, int $status): void
    {
        $now = now();
        DB::table('ai_employees')->insert([
            'userid' => $bot->userid,
            'preset' => $preset,
            'intro' => $intro,
            'skills' => json_encode(self::SKILLS),
            // name 为空：跟随该来源的默认模型
            'model' => json_encode(['default' => ['type' => $vendor, 'name' => ''], 'range' => 'all']),
            'scope' => json_encode(['users' => ['type' => 'all'], 'mention' => true]),
            'instructions' => trim((string)($setting[$vendor . '_system'] ?? '')) ?: null,
            'status' => $status,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    private function botWithoutEmployee(string $vendor): ?object
    {
        $bot = DB::table('users')->where('email', "ai-{$vendor}@bot.system")->where('bot', 1)->first();
        if (!$bot || DB::table('ai_employees')->where('userid', $bot->userid)->exists()) {
            return null;
        }
        return $bot;
    }

    private function aibotSetting(): array
    {
        $value = json_decode((string)DB::table('settings')->where('name', 'aibotSetting')->value('setting'), true);
        if (!is_array($value)) {
            return [];
        }
        if (empty($value['claude_key']) && !empty($value['claude_token'])) {
            $value['claude_key'] = $value['claude_token'];
        }
        return $value;
    }

    private function enabled(array $setting, string $vendor): bool
    {
        if (trim((string)($setting[$vendor . '_key'] ?? '')) !== '') {
            return true;
        }
        return $vendor === 'ollama' && trim((string)($setting['ollama_base_url'] ?? '')) !== '';
    }
}
