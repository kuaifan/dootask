<?php

namespace Tests\Unit;

use App\Models\User;
use App\Module\Base;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class UserNicknameMapTest extends TestCase
{
    use DatabaseTransactions;

    public function test_returns_empty_for_no_valid_userids(): void
    {
        $this->assertSame([], User::nicknameMap([]));
        $this->assertSame([], User::nicknameMap([0, null, '']));
    }

    public function test_resolves_masked_email_when_nickname_is_empty_and_respects_scope(): void
    {
        $named = User::createInstance([
            'email' => 'named-map-test@dootask.com',
            'nickname' => '张三',
            'bot' => 0,
        ]);
        $named->save();

        $unnamed = User::createInstance([
            'email' => 'unnamed-map-test@dootask.com',
            'nickname' => '',
            'bot' => 0,
        ]);
        $unnamed->save();

        $bot = User::createInstance([
            'email' => 'bot-map-test@dootask.com',
            'nickname' => '测试机器人',
            'bot' => 1,
        ]);
        $bot->save();

        $map = User::nicknameMap([$named->userid, $unnamed->userid, $bot->userid]);

        $this->assertSame('张三', $map[$named->userid]);
        $this->assertSame(Base::formatName('unnamed-map-test@dootask.com'), $map[$unnamed->userid]);
        $this->assertNotSame('***', $map[$unnamed->userid]);
        $this->assertSame('测试机器人', $map[$bot->userid]);

        $filtered = User::nicknameMap(
            [$named->userid, $unnamed->userid, $bot->userid],
            fn($q) => $q->whereBot(0)->whereNull('disable_at')
        );
        $this->assertArrayHasKey($named->userid, $filtered);
        $this->assertArrayHasKey($unnamed->userid, $filtered);
        $this->assertArrayNotHasKey($bot->userid, $filtered);
    }
}
