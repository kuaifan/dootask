<?php

namespace Tests\Feature;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class AiEmployeeMigrationTest extends TestCase
{
    private const CONNECTION = 'ai_employee_migration_test';

    public function test_converts_bots_once_and_keeps_accounts(): void
    {
        $this->isolated(function ($migration) {
            $assistant = $this->user('ai-dooai@bot.system', 'Doo AI', 1, true);
            $openai = $this->user('ai-openai@bot.system', '聪明的小海豚 (GPT)');
            $claude = $this->user('ai-claude@bot.system', 'Claude', 1, true);
            $ollama = $this->user('ai-ollama@bot.system', 'Ollama');
            $noKey = $this->user('ai-deepseek@bot.system', 'DeepSeek');
            $own = $this->user('user-session-abc@bot.system', '自建机器人');
            $this->setting([
                'openai_key' => 'test-key', 'openai_system' => '只说中文',
                'claude_token' => 'test-key',
                'ollama_base_url' => 'http://ollama.invalid',
                'deepseek_key' => ' ',
            ]);
            $before = DB::table('users')->orderBy('userid')->get()->keyBy('userid')->all();

            $migration->up();

            $rows = DB::table('ai_employees')->get()->keyBy('userid');
            $this->assertEqualsCanonicalizing([$assistant, $openai, $claude, $ollama], $rows->keys()->all());
            $this->assertSame('assistant', $rows[$assistant]->preset);
            $this->assertSame(1, (int)$rows[$assistant]->status);
            $this->assertSame(0, (int)$rows[$claude]->status, '原来停用的转来后仍是停用');
            $this->assertSame('只说中文', $rows[$openai]->instructions);
            $this->assertSame('openai', json_decode($rows[$openai]->model, true)['default']['type']);
            $this->assertSame('all', json_decode($rows[$openai]->model, true)['range']);
            $this->assertNotContains('project', json_decode($rows[$openai]->skills, true));

            $after = DB::table('users')->orderBy('userid')->get()->keyBy('userid')->all();
            $this->assertSame('AI 助手', $after[$assistant]->nickname);
            $this->assertNull($after[$assistant]->disable_at);
            $this->assertSame($before[$assistant]->email, $after[$assistant]->email);
            foreach ([$openai, $claude, $ollama, $noKey, $own] as $userid) {
                $this->assertEquals($before[$userid], $after[$userid]);
            }

            $first = DB::table('ai_employees')->orderBy('id')->get()->all();
            $migration->up();
            $this->assertEquals($first, DB::table('ai_employees')->orderBy('id')->get()->all());
            $this->assertEquals($after, DB::table('users')->orderBy('userid')->get()->keyBy('userid')->all());
        });
    }

    public function test_rerun_keeps_admin_changes(): void
    {
        $this->isolated(function ($migration) {
            $assistant = $this->user('ai-dooai@bot.system', 'Doo AI');
            $migration->up();
            DB::table('users')->where('userid', $assistant)->update(['nickname' => '小助']);
            DB::table('ai_employees')->where('userid', $assistant)->update(['skills' => '["task"]']);

            $migration->up();

            $this->assertSame('小助', DB::table('users')->where('userid', $assistant)->value('nickname'));
            $this->assertSame('["task"]', DB::table('ai_employees')->where('userid', $assistant)->value('skills'));
        });
    }

    public function test_fresh_install_creates_no_account(): void
    {
        $this->isolated(function ($migration) {
            $migration->up();
            $this->assertSame(0, DB::table('users')->count());
            $this->assertSame(0, DB::table('ai_employees')->count());
        });
    }

    /**
     * 在随机前缀的一组表里运行，不触及本机数据
     */
    private function isolated(callable $callback): void
    {
        $default = DB::getDefaultConnection();
        $config = DB::connection()->getConfig();
        $config['prefix'] = 'aet_' . bin2hex(random_bytes(4)) . '_';
        config(['database.connections.' . self::CONNECTION => $config]);
        $schema = DB::connection(self::CONNECTION)->getSchemaBuilder();
        $originalSchema = Schema::getFacadeRoot();

        $path = database_path('migrations/2026_11_22_000001_create_ai_employees_table.php');
        require_once $path;
        $migration = new \CreateAiEmployeesTable();

        DB::setDefaultConnection(self::CONNECTION);
        Schema::swap($schema);
        try {
            $schema->create('users', function (Blueprint $table) {
                $table->bigIncrements('userid');
                $table->string('email', 100);
                $table->string('nickname');
                $table->string('az', 10)->default('');
                $table->string('pinyin')->default('');
                $table->tinyInteger('bot')->default(0);
                $table->timestamp('disable_at')->nullable();
            });
            $schema->create('settings', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->string('name', 100);
                $table->longText('setting')->nullable();
            });
            $callback($migration);
        } finally {
            $schema->dropIfExists('ai_employees');
            $schema->dropIfExists('settings');
            $schema->dropIfExists('users');
            DB::setDefaultConnection($default);
            Schema::swap($originalSchema);
            DB::purge(self::CONNECTION);
        }
    }

    private function user(string $email, string $nickname, int $bot = 1, bool $disabled = false): int
    {
        return DB::table('users')->insertGetId([
            'email' => $email,
            'nickname' => $nickname,
            'bot' => $bot,
            'disable_at' => $disabled ? '2026-01-01 00:00:00' : null,
        ]);
    }

    private function setting(array $value): void
    {
        DB::table('settings')->insert(['name' => 'aibotSetting', 'setting' => json_encode($value)]);
    }
}
