<?php

namespace Tests\Unit;

use App\Module\AppPush\PushContentFormatter;
use App\Module\Doo;
use Tests\TestCase;

class PushContentFormatterTest extends TestCase
{
    protected function tearDown(): void
    {
        Doo::setLanguage('zh');
        parent::tearDown();
    }

    public function test_full_mode_preserves_private_and_group_format(): void
    {
        $setting = ['content_mode' => 'full'];

        $private = PushContentFormatter::format('张三', "你好\r\n世界", false, '', $setting, 'MyApp');
        $this->assertSame(['title' => '张三', 'body' => '你好世界'], $private);

        $group = PushContentFormatter::format('张三', '下午开会', true, '研发群', $setting, 'MyApp');
        $this->assertSame(['title' => '研发群', 'body' => '张三: 下午开会'], $group);

        $this->assertNull(PushContentFormatter::format('张三', " \r\n ", false, '', $setting, 'MyApp'));
    }

    public function test_privacy_mode_hides_all_message_details_and_skips_empty_messages(): void
    {
        Doo::setLanguage('zh');
        $setting = ['content_mode' => 'privacy'];

        $private = PushContentFormatter::format('张三', '机密合同金额500万', false, '', $setting, '企业办公');
        $this->assertSame(['title' => '企业办公', 'body' => '您有一条新消息'], $private);

        $group = PushContentFormatter::format('李四', '内部报价单', true, '核心管理群', $setting, '企业办公');
        $this->assertSame(['title' => '企业办公', 'body' => '您有一条新消息'], $group);

        // 切换接收人语言时隐私提醒自动翻译
        Doo::setLanguage('en');
        $en = PushContentFormatter::format('李四', 'Secret message', false, '', $setting, 'CorpIM');
        $this->assertSame(['title' => 'CorpIM', 'body' => 'You have a new message'], $en);

        // 原消息内容为空时不误推固定文案
        $this->assertNull(PushContentFormatter::format('张三', '', true, '核心管理群', $setting, '企业办公'));
    }

    public function test_custom_mode_replaces_variables_without_recursive_injection(): void
    {
        Doo::setLanguage('zh');
        $setting = [
            'content_mode' => 'custom',
            'custom_title' => '[{app}] {dialog}',
            'custom_content' => '{sender} 发来: {content}',
            'custom_group_enable' => 'close',
        ];

        $private = PushContentFormatter::format('张三', '包含 {app} 和 {sender} 字面量', false, '', $setting, 'DooTask');
        $this->assertSame([
            'title' => '[DooTask] 张三',
            'body' => '张三 发来: 包含 {app} 和 {sender} 字面量',
        ], $private);

        $group = PushContentFormatter::format('张三', '进度同步', true, '产品群', $setting, 'DooTask');
        $this->assertSame([
            'title' => '[DooTask] 产品群',
            'body' => '张三 发来: 进度同步',
        ], $group);
    }

    public function test_custom_mode_supports_separate_group_template(): void
    {
        $setting = [
            'content_mode' => 'custom',
            'custom_title' => '{sender}',
            'custom_content' => '发来一条私聊消息',
            'custom_group_enable' => 'open',
            'custom_group_title' => '{group}',
            'custom_group_content' => '群内有新消息',
        ];

        $this->assertSame(
            ['title' => '张三', 'body' => '发来一条私聊消息'],
            PushContentFormatter::format('张三', '敏感正文', false, '', $setting, 'DooTask')
        );
        $this->assertSame(
            ['title' => '项目群', 'body' => '群内有新消息'],
            PushContentFormatter::format('张三', '敏感正文', true, '项目群', $setting, 'DooTask')
        );
    }

    public function test_custom_mode_empty_render_falls_back_safely_without_leaking_plaintext(): void
    {
        Doo::setLanguage('zh');
        $setting = [
            'content_mode' => 'custom',
            'custom_title' => '{group}',
            'custom_content' => '{group}',
            'custom_group_enable' => 'close',
        ];

        // 私聊时 {group} 为空，回退到系统名和默认提醒，绝不泄露原文
        $result = PushContentFormatter::format('张三', '绝密内容', false, '', $setting, '企业IM');
        $this->assertSame(['title' => '企业IM', 'body' => '您有一条新消息'], $result);
    }

    public function test_validate_rules(): void
    {
        $this->assertNull(PushContentFormatter::validate(['doopush' => 'system']));
        $this->assertNull(PushContentFormatter::validate(['doopush' => 'system', 'content_mode' => 'privacy']));
        $this->assertNull(PushContentFormatter::validate(['doopush' => 'close', 'content_mode' => 'custom']));

        $this->assertSame('推送内容模式错误', PushContentFormatter::validate(['doopush' => 'system', 'content_mode' => 'invalid']));
        $this->assertSame('群聊格式开关参数错误', PushContentFormatter::validate(['doopush' => 'system', 'custom_group_enable' => 'yes']));
        $this->assertSame('推送标题不能为空', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => '',
            'custom_content' => '新消息',
        ]));
        $this->assertSame('推送内容不能为空', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => '提醒',
            'custom_content' => '   ',
        ]));
        $this->assertSame('群聊推送标题不能为空', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => '提醒',
            'custom_content' => '新消息',
            'custom_group_enable' => 'open',
            'custom_group_title' => '',
            'custom_group_content' => '群消息',
        ]));
        $this->assertSame('群聊推送内容不能为空', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => '提醒',
            'custom_content' => '新消息',
            'custom_group_enable' => 'open',
            'custom_group_title' => '群提醒',
            'custom_group_content' => '',
        ]));
        $this->assertSame('推送标题不能超过100个字符', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => str_repeat('字', 101),
            'custom_content' => '新消息',
        ]));
        $this->assertSame('推送内容不能超过200个字符', PushContentFormatter::validate([
            'doopush' => 'system',
            'content_mode' => 'custom',
            'custom_title' => '提醒',
            'custom_content' => str_repeat('字', 201),
        ]));
    }
}
