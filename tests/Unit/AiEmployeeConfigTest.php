<?php

namespace Tests\Unit;

use App\Models\AiEmployee;
use App\Models\WebSocketDialog;
use App\Module\AiEmployee\EmployeeAccess;
use App\Module\AiEmployee\EmployeeMode;
use App\Module\AiEmployee\EmployeeModel;
use Tests\TestCase;

class AiEmployeeConfigTest extends TestCase
{
    private function setting(array $merge = []): array
    {
        return array_merge([
            'dooai_key' => 'test-key',
            'dooai_models' => '[{"id":"doo-lite"},{"id":"doo-pro"},{"id":"doo-hidden","hidden":true}]',
            'dooai_model' => 'doo-pro',
            'openai_key' => 'test-key',
            'openai_models' => "gpt-a|GPT A\ngpt-b",
            'openai_model' => 'gpt-a',
            'claude_key' => '',
            'claude_models' => 'claude-a',
        ], $merge);
    }

    public function test_only_enabled_and_visible_models_are_offered(): void
    {
        $names = array_column(EmployeeModel::enabled($this->setting()), 'name');
        $this->assertSame(['doo-pro', 'doo-lite', 'gpt-a', 'gpt-b'], $names);
    }

    public function test_empty_name_follows_source_default(): void
    {
        $config = ['default' => ['type' => 'dooai', 'name' => ''], 'range' => 'all'];
        $this->assertSame('doo-pro', EmployeeModel::resolve($config, $this->setting())['name']);
        $this->assertSame('doo-lite', EmployeeModel::resolve($config, $this->setting(['dooai_model' => 'doo-lite']))['name']);
    }

    public function test_selection_outside_range_is_ignored(): void
    {
        $config = ['default' => ['type' => 'dooai', 'name' => ''], 'range' => [['type' => 'openai', 'name' => 'gpt-b']]];
        $this->assertSame(['doo-pro', 'gpt-b'], array_column(EmployeeModel::options($config, $this->setting()), 'name'));

        $resolve = fn($type, $name) => EmployeeModel::resolve($config, $this->setting(), ['type' => $type, 'name' => $name])['name'];
        $this->assertSame('gpt-b', $resolve('openai', 'gpt-b'));
        $this->assertSame('doo-pro', $resolve('openai', 'gpt-a'));
        $this->assertSame('doo-pro', $resolve('claude', 'claude-a'));
    }

    public function test_falls_back_inside_range_when_default_source_is_off(): void
    {
        $config = ['default' => ['type' => 'dooai', 'name' => ''], 'range' => [['type' => 'openai', 'name' => 'gpt-b']]];
        $this->assertSame('gpt-b', EmployeeModel::resolve($config, $this->setting(['dooai_key' => '']))['name']);
        $this->assertNull(EmployeeModel::resolve($config, $this->setting(['dooai_key' => '', 'openai_key' => ''])));
    }

    public function test_array_fields_are_encoded_once(): void
    {
        $values = [
            'skills' => ['task', 'mcp:*'],
            'model' => ['default' => ['type' => 'dooai', 'name' => ''], 'range' => 'all'],
            'scope' => ['users' => ['type' => 'all'], 'mention' => true],
        ];
        $employee = AiEmployee::createInstance($values);
        foreach ($values as $key => $value) {
            $this->assertSame($value, $employee->$key);
            $this->assertSame($value, json_decode($employee->getAttributes()[$key], true));
        }
    }

    public function test_assistant_cannot_be_disabled(): void
    {
        $scope = ['users' => ['type' => 'all']];
        $assistant = AiEmployee::createInstance(['preset' => 'assistant', 'status' => 0, 'scope' => $scope]);
        $other = AiEmployee::createInstance(['preset' => '', 'status' => 0, 'scope' => $scope]);
        $this->assertTrue(EmployeeAccess::canUse($assistant, 8, []));
        $this->assertFalse(EmployeeAccess::canUse($other, 8, []));
    }

    public function test_custom_scope_and_missing_scope(): void
    {
        $employee = AiEmployee::createInstance(['preset' => '', 'status' => 1, 'scope' => [
            'users' => ['type' => 'custom', 'userids' => [8], 'departments' => [3]],
        ]]);
        $this->assertTrue(EmployeeAccess::canUse($employee, 8, []));
        $this->assertTrue(EmployeeAccess::canUse($employee, 9, [3]));
        $this->assertFalse(EmployeeAccess::canUse($employee, 9, [4]));
        $this->assertFalse(EmployeeAccess::canMention($employee));

        $broken = AiEmployee::createInstance(['preset' => '', 'status' => 1, 'scope' => []]);
        $this->assertFalse(EmployeeAccess::canUse($broken, 8, []));
    }

    public function test_mode_cap_limits_member_choices(): void
    {
        $employee = fn($mode) => AiEmployee::createInstance(['preset' => '', 'status' => 1, 'scope' => ['mode' => $mode]]);
        $this->assertSame(['ro', 'auto'], EmployeeMode::options($employee(null)));
        $this->assertSame(['ro'], EmployeeMode::options($employee('ro')));
        $this->assertSame(['ro', 'auto', 'full'], EmployeeMode::options($employee('full')));
        $this->assertSame('auto', EmployeeMode::normalize('bogus'));

        // 群里按自动，不超过最高允许
        $group = WebSocketDialog::createInstance(['type' => 'group']);
        $this->assertSame('auto', EmployeeMode::effective($employee('full'), $group, 8));
        $this->assertSame('ro', EmployeeMode::effective($employee('ro'), $group, 8));
    }
}
