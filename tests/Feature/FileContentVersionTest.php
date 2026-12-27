<?php

namespace Tests\Feature;

use App\Exceptions\ApiException;
use App\Http\Controllers\Api\FileController;
use App\Models\File;
use App\Models\FileContent;
use App\Models\User;
use App\Services\RequestContext;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class FileContentVersionTest extends TestCase
{
    use DatabaseTransactions;

    private FileController $controller;
    private File $file;

    protected function setUp(): void
    {
        parent::setUp();
        $user = User::createInstance([
            'email' => uniqid('version_') . '@example.test',
            'nickname' => '编辑者',
            'password' => 'test',
            'encrypt' => 'test',
        ]);
        $user->save();
        RequestContext::save('auth', $user->fresh());
        $this->file = File::createInstance([
            'name' => '版本测试',
            'type' => 'document',
            'ext' => 'md',
            'userid' => $user->userid,
            'created_id' => $user->userid,
        ]);
        $this->file->save();
        $this->controller = new FileController();
    }

    protected function tearDown(): void
    {
        foreach (FileContent::whereFid($this->file->id)->pluck('content') as $json) {
            $path = public_path(json_decode($json, true)['url']);
            if (is_file($path)) {
                unlink($path);
            }
        }
        parent::tearDown();
    }

    public function test_stale_save_cannot_replace_a_newer_version_even_for_a_blank_or_same_size_file(): void
    {
        $this->assertSame(0, $this->read()['version_id']);
        $first = $this->save('first', 0);
        $this->assertConflict(fn () => $this->save('stale', 0), $first);

        $base = $this->read()['version_id'];
        $this->assertSame($first, $base);
        $latest = $this->save('other', $base);
        $this->assertGreaterThan($base, $latest);
        $this->assertConflict(fn () => $this->save('old window', $base), $latest);

        $this->assertSame('other', $this->read()['content']['content']);
        $this->assertSame($latest, $this->read()['version_id']);
        $this->assertSame(5, (int) $this->file->fresh()->size);
        $this->assertSame(2, FileContent::whereFid($this->file->id)->count());
    }

    public function test_restore_creates_a_new_version_and_invalidates_older_editors(): void
    {
        $first = $this->save('first', 0);
        $second = $this->save('second', $first);
        $this->assertSame($first, $this->read($first)['version_id']);
        $this->assertConflict(fn () => $this->restore($first, $first), $second);

        $this->restore($first, $second);
        $restored = $this->read();
        $this->assertGreaterThan($second, $restored['version_id']);
        $this->assertSame('first', $restored['content']['content']);
        $this->assertConflict(fn () => $this->save('stale', $second), $restored['version_id']);
        $this->assertSame(3, FileContent::whereFid($this->file->id)->count());
    }

    public function test_legacy_save_without_a_version_still_invalidates_open_editors(): void
    {
        $first = $this->save('one', 0);
        $latest = $this->save('legacy');
        $this->assertConflict(fn () => $this->save('stale', $first), $latest);
    }

    private function read(int $historyId = 0): array
    {
        request()->replace(['id' => $this->file->id, 'history_id' => $historyId]);
        return $this->controller->content()['data'];
    }

    private function save(string $text, ?int $base = null): int
    {
        $params = [
            'id' => $this->file->id,
            'content' => json_encode(['type' => 'md', 'content' => $text]),
        ];
        if ($base !== null) {
            $params['base_version_id'] = $base;
        }
        request()->replace($params);
        return $this->controller->content__save()['data']->id;
    }

    private function restore(int $historyId, int $base): void
    {
        request()->replace(['id' => $this->file->id, 'history_id' => $historyId, 'base_version_id' => (string) $base]);
        $this->controller->content__restore();
    }

    private function assertConflict(callable $operation, int $expectedVersion): void
    {
        try {
            $operation();
            $this->fail('Expected a version conflict');
        } catch (ApiException $e) {
            $this->assertSame('version_conflict', $e->getData()['code']);
            $this->assertSame($expectedVersion, $e->getData()['current_version_id']);
        }
    }
}
