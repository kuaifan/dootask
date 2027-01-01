<?php

namespace Tests\Unit;

use App\Exceptions\ApiException;
use App\Http\Controllers\Api\FileController;
use App\Models\File;
use App\Models\FileContent;
use App\Models\FileLink;
use App\Models\FileUser;
use App\Models\User;
use App\Models\UserDevice;
use App\Module\Base;
use App\Module\Doo;
use App\Module\Interface\DooSo;
use App\Module\Manticore\ManticoreFile;
use App\Services\RequestContext;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Facade;
use Mockery;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Tests\TestCase;

class FileSecurityP2Test extends TestCase
{
    use DatabaseTransactions;

    private string $uploadRelativeDir = '';

    private string $outsideTempDir = '';

    /** @var array<int, string> */
    private array $cleanupDirs = [];

    /** @var array<int, string> */
    private array $cacheKeysToClean = [];

    protected function setUp(): void
    {
        parent::setUp();

        $id = 'phpunit_filesec_p2_' . bin2hex(random_bytes(6));
        $this->uploadRelativeDir = 'uploads/tmp/' . $id;
        $uploadAbsDir = public_path($this->uploadRelativeDir);
        if (!is_dir($uploadAbsDir)) {
            mkdir($uploadAbsDir, 0775, true);
        }
        $this->cleanupDirs[] = $uploadAbsDir;

        $this->outsideTempDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . $id;
        if (!is_dir($this->outsideTempDir)) {
            mkdir($this->outsideTempDir, 0775, true);
        }
        $this->cleanupDirs[] = $this->outsideTempDir;
    }

    protected function tearDown(): void
    {
        RequestContext::clean();
        Mockery::close();
        foreach ($this->cacheKeysToClean as $key) {
            Cache::forget($key);
        }
        $this->cacheKeysToClean = [];
        foreach ($this->cleanupDirs as $dir) {
            if (is_dir($dir)) {
                Base::deleteDirAndFile($dir);
            }
        }
        $this->cleanupDirs = [];
        parent::tearDown();
    }

    private function makeUser(string $prefix): User
    {
        $user = User::createInstance([
            'email' => uniqid($prefix . '_', true) . '@test.local',
            'nickname' => $prefix,
            'identity' => ['normal'],
            'bot' => 0,
        ]);
        $user->save();
        return $user;
    }

    private function makeSharedFile(User $owner, int $guestAccess = 0, string $type = 'document', string $ext = 'md'): File
    {
        $file = File::createInstance([
            'pid' => 0,
            'pids' => '',
            'name' => 'sec_p2_' . bin2hex(random_bytes(4)),
            'type' => $type,
            'ext' => $ext,
            'userid' => $owner->userid,
            'created_id' => $owner->userid,
            'guest_access' => $guestAccess,
        ]);
        $file->save();
        $file->share = 1;
        $file->pshare = $file->id;
        $file->save();
        return $file;
    }

    private function shareFileTo(File $file, User $target, int $permission): void
    {
        FileUser::createInstance([
            'file_id' => $file->id,
            'userid' => $target->userid,
            'permission' => $permission,
        ])->save();
    }

    /**
     * 以指定用户身份绑定 Request 并直接调用 FileController::link()
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    private function callFileLink(?User $user, array $query): array
    {
        $request = Request::create('/api/file/link', 'GET', $query);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();

        $doo = Mockery::mock(DooSo::class);
        $doo->shouldReceive('translate')->andReturnUsing(fn ($value) => (string) $value);
        RequestContext::save('doo_instance', $doo);
        if ($user !== null) {
            Doo::load(Doo::tokenEncode($user->userid, (string) $user->email, (string) $user->encrypt, 1));
            RequestContext::save('auth', $user);
        }

        return (new FileController())->link();
    }

    /**
     * 以游客或指定用户身份调用 FileController::one()
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    private function callFileOne(?User $user, array $query): array
    {
        $request = Request::create('/api/file/one', 'GET', $query);
        $this->app->instance('request', $request);
        Facade::clearResolvedInstance('request');
        RequestContext::clean();

        $doo = Mockery::mock(DooSo::class);
        $doo->shouldReceive('translate')->andReturnUsing(fn ($value) => (string) $value);
        RequestContext::save('doo_instance', $doo);
        if ($user !== null) {
            Doo::load(Doo::tokenEncode($user->userid, (string) $user->email, (string) $user->encrypt, 1));
            RequestContext::save('auth', $user);
        }

        return (new FileController())->one();
    }

    public function test_readonly_user_fetching_link_does_not_overwrite_guest_access(): void
    {
        $owner = $this->makeUser('link_owner');
        $reader = $this->makeUser('link_reader');
        $file = $this->makeSharedFile($owner, 1);
        $this->shareFileTo($file, $reader, 0);

        // 1. 只读用户打开链接弹窗（不传 guest_access）：成功获取个人链接，且不覆写 guest_access=1
        $res = $this->callFileLink($reader, ['id' => $file->id, 'refresh' => 'no']);
        $this->assertSame(1, $res['ret']);
        $this->assertNotEmpty($res['data']['url']);
        $this->assertNotEmpty($res['data']['code']);
        $this->assertSame(1, $res['data']['guest_access']);
        $this->assertSame(0, $res['data']['permission']);
        $this->assertSame(1, intval($file->fresh()->guest_access));

        // 2. 只读用户传入空字符串 guest_access='' 或刷新自己的个人链接，同样不得覆写 guest_access
        $oldCode = $res['data']['code'];
        $refreshed = $this->callFileLink($reader, ['id' => $file->id, 'refresh' => 'yes', 'guest_access' => '']);
        $this->assertSame(1, $refreshed['ret']);
        $this->assertNotSame($oldCode, $refreshed['data']['code']);
        $this->assertSame(1, $refreshed['data']['guest_access']);
        $this->assertSame(1, intval($file->fresh()->guest_access));

        // 3. 游客通过该链接码访问 api/file/one 仍可正常预览（因为 guest_access 仍为 1）
        $guestPreview = $this->callFileOne(null, ['id' => $refreshed['data']['code']]);
        $this->assertSame(1, $guestPreview['ret']);
        $this->assertSame($file->id, intval($guestPreview['data']['id']));
    }

    public function test_readonly_user_cannot_enable_or_disable_guest_access(): void
    {
        $owner = $this->makeUser('ro_owner');
        $reader = $this->makeUser('ro_reader');

        // 场景 A：原值 guest_access=0，只读用户尝试开启（guest_access=yes）必须被拒
        $privateFile = $this->makeSharedFile($owner, 0);
        $this->shareFileTo($privateFile, $reader, 0);

        $enableAttempt = $this->callFileLink($reader, [
            'id' => $privateFile->id,
            'refresh' => 'no',
            'guest_access' => 'yes',
        ]);
        $this->assertSame(0, $enableAttempt['ret']);
        $this->assertSame('没有修改写入权限', $enableAttempt['msg']);
        $this->assertSame(0, intval($privateFile->fresh()->guest_access));

        // 场景 B：原值 guest_access=1，只读用户尝试关闭（guest_access=no）必须被拒
        $publicFile = $this->makeSharedFile($owner, 1);
        $this->shareFileTo($publicFile, $reader, 0);

        $disableAttempt = $this->callFileLink($reader, [
            'id' => $publicFile->id,
            'refresh' => 'no',
            'guest_access' => 'no',
        ]);
        $this->assertSame(0, $disableAttempt['ret']);
        $this->assertSame('没有修改写入权限', $disableAttempt['msg']);
        $this->assertSame(1, intval($publicFile->fresh()->guest_access));
    }

    public function test_readonly_user_old_client_passing_unchanged_guest_access_succeeds_without_modifying_db(): void
    {
        $owner = $this->makeUser('compat_owner');
        $reader = $this->makeUser('compat_reader');

        // 场景 A：数据库 guest_access=0，旧版 App / 旧缓存 Web 打开链接弹窗固定传 guest_access=no -> 兼容放行
        $privateFile = $this->makeSharedFile($owner, 0);
        $this->shareFileTo($privateFile, $reader, 0);

        $compatPrivate = $this->callFileLink($reader, [
            'id' => $privateFile->id,
            'refresh' => 'no',
            'guest_access' => 'no',
        ]);
        $this->assertSame(1, $compatPrivate['ret']);
        $this->assertNotEmpty($compatPrivate['data']['url']);
        $this->assertNotEmpty($compatPrivate['data']['code']);
        $this->assertSame(0, $compatPrivate['data']['guest_access']);
        $this->assertSame(0, $compatPrivate['data']['permission']);
        $this->assertSame(0, intval($privateFile->fresh()->guest_access));

        // 场景 B：数据库 guest_access=1，旧客户端固定传 guest_access=yes -> 兼容放行且不改库
        $publicFile = $this->makeSharedFile($owner, 1);
        $this->shareFileTo($publicFile, $reader, 0);

        $compatPublic = $this->callFileLink($reader, [
            'id' => $publicFile->id,
            'refresh' => 'no',
            'guest_access' => 'yes',
        ]);
        $this->assertSame(1, $compatPublic['ret']);
        $this->assertNotEmpty($compatPublic['data']['url']);
        $this->assertNotEmpty($compatPublic['data']['code']);
        $this->assertSame(1, $compatPublic['data']['guest_access']);
        $this->assertSame(0, $compatPublic['data']['permission']);
        $this->assertSame(1, intval($publicFile->fresh()->guest_access));
    }

    public function test_write_collaborator_and_owner_can_toggle_guest_access(): void
    {
        $owner = $this->makeUser('rw_owner');
        $editor = $this->makeUser('rw_editor');
        $outsider = $this->makeUser('rw_outsider');

        $file = $this->makeSharedFile($owner, 0);
        $this->shareFileTo($file, $editor, 1);

        // 1. 具备写权限的协作者可正常开启 guest_access
        $enabled = $this->callFileLink($editor, [
            'id' => $file->id,
            'refresh' => 'no',
            'guest_access' => 'yes',
        ]);
        $this->assertSame(1, $enabled['ret']);
        $this->assertSame(1, $enabled['data']['guest_access']);
        $this->assertSame(1, $enabled['data']['permission']);
        $this->assertSame(1, intval($file->fresh()->guest_access));

        // 2. 具备写权限的协作者可正常关闭 guest_access
        $disabled = $this->callFileLink($editor, [
            'id' => $file->id,
            'refresh' => 'no',
            'guest_access' => 'no',
        ]);
        $this->assertSame(1, $disabled['ret']);
        $this->assertSame(0, $disabled['data']['guest_access']);
        $this->assertSame(0, intval($file->fresh()->guest_access));

        // 3. 所有者可正常开启 guest_access
        $ownerEnabled = $this->callFileLink($owner, [
            'id' => $file->id,
            'refresh' => 'no',
            'guest_access' => 'yes',
        ]);
        $this->assertSame(1, $ownerEnabled['ret']);
        $this->assertSame(1, $ownerEnabled['data']['guest_access']);
        $this->assertSame(1000, $ownerEnabled['data']['permission']);
        $this->assertSame(1, intval($file->fresh()->guest_access));

        // 4. 无权限用户仍被 permissionFind 拦截
        $this->expectException(ApiException::class);
        $this->callFileLink($outsider, ['id' => $file->id]);
    }

    public function test_manticore_file_blocks_path_traversal_null_byte_and_symlink_escape(): void
    {
        // 在 uploads 外部创建一个机密文件，构造指向它的符号链接
        $outsideSecret = $this->outsideTempDir . DIRECTORY_SEPARATOR . 'secret.txt';
        file_put_contents($outsideSecret, 'TOP_SECRET_OUTSIDE_UPLOADS_CONTENT');

        $symlinkRelative = $this->uploadRelativeDir . '/escape_link.txt';
        $symlinkFull = public_path($symlinkRelative);
        $this->assertTrue(@symlink($outsideSecret, $symlinkFull));

        $maliciousInputs = [
            'uploads/../../.env',
            'uploads/file/../../../.env',
            'uploads/%2e%2e/%2e%2e/.env',
            'uploads\\..\\..\\.env',
            'https://example.com/uploads/../../.env',
            'https://example.com/uploads/%2e%2e/%2e%2e/.env',
            $this->uploadRelativeDir . "/valid.txt\0.png",
            $this->uploadRelativeDir . '/valid.txt%00.png',
            'uploads/./valid.txt',
            'uploads/',
            $this->uploadRelativeDir,
            '/etc/passwd',
            $symlinkRelative,
        ];

        foreach ($maliciousInputs as $input) {
            $result = ManticoreFile::extractFileContentPaginated($input);
            $this->assertIsArray($result, "Expected array response for: {$input}");
            $this->assertArrayHasKey('error', $result, "Expected error for malicious path: {$input}");
            $this->assertArrayNotHasKey('content', $result, "Must not leak content for: {$input}");
        }
    }

    public function test_manticore_file_extracts_valid_uploads_text_mind_and_drawio_and_blocks_tampered_file_content_url(): void
    {
        $owner = $this->makeUser('mf_owner');

        // 1. 合法 uploads/ 文本文件（含相对路径与 URL 形式）正常提取
        $txtRelative = $this->uploadRelativeDir . '/hello.txt';
        file_put_contents(public_path($txtRelative), "DooTask P2 Security Verified\nSecond line");

        $txtRes = ManticoreFile::extractFileContentPaginated($txtRelative);
        $this->assertArrayNotHasKey('error', $txtRes);
        $this->assertStringContainsString('DooTask P2 Security Verified', $txtRes['content']);

        $urlRes = ManticoreFile::extractFileContentPaginated('https://example.com/' . $txtRelative);
        $this->assertArrayNotHasKey('error', $urlRes);
        $this->assertStringContainsString('DooTask P2 Security Verified', $urlRes['content']);

        // 2. 合法 uploads/ mind 文件（无后缀名，与 content__save 落盘一致）正常提取
        $mindRelative = $this->uploadRelativeDir . '/' . md5('valid_mind');
        $mindJson = json_encode([
            'root' => [
                'data' => ['id' => 'r1', 'text' => '安全加固路线图'],
                'children' => [
                    ['data' => ['id' => 'c1', 'text' => '路径边界校验'], 'children' => []],
                ],
            ],
        ], JSON_UNESCAPED_UNICODE);
        file_put_contents(public_path($mindRelative), (string) $mindJson);

        $mindFile = $this->makeSharedFile($owner, 0, 'mind', 'mind');
        FileContent::createInstance([
            'fid' => $mindFile->id,
            'content' => ['type' => 'mind', 'url' => $mindRelative],
            'text' => '',
            'size' => strlen((string) $mindJson),
            'userid' => $owner->userid,
        ])->save();

        $mindExtracted = ManticoreFile::extractFileContentPaginated($mindFile);
        $this->assertArrayNotHasKey('error', $mindExtracted);
        $this->assertStringContainsString('安全加固路线图', $mindExtracted['content']);
        $this->assertStringContainsString('路径边界校验', $mindExtracted['content']);

        // 3. 合法 uploads/ drawio 文件正常提取
        $drawioRelative = $this->uploadRelativeDir . '/' . md5('valid_drawio');
        $drawioXml = '<mxfile><diagram id="d1" name="架构图"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="纵深防御网关" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>';
        file_put_contents(public_path($drawioRelative), $drawioXml);

        $drawioFile = $this->makeSharedFile($owner, 0, 'drawio', 'drawio');
        FileContent::createInstance([
            'fid' => $drawioFile->id,
            'content' => ['type' => 'drawio', 'url' => $drawioRelative],
            'text' => '',
            'size' => strlen($drawioXml),
            'userid' => $owner->userid,
        ])->save();

        $drawioExtracted = ManticoreFile::extractFileContentPaginated($drawioFile);
        $this->assertArrayNotHasKey('error', $drawioExtracted);
        $this->assertStringContainsString('纵深防御网关', $drawioExtracted['content']);

        // 4. mind / drawio 的 FileContent.url 指向穿越路径或逃逸符号链接时必须被阻断
        $outsideMind = $this->outsideTempDir . DIRECTORY_SEPARATOR . 'outside.mind';
        file_put_contents($outsideMind, (string) $mindJson);
        $escapeMindRelative = $this->uploadRelativeDir . '/escape_mind';
        $this->assertTrue(@symlink($outsideMind, public_path($escapeMindRelative)));

        $tamperedMindFile = $this->makeSharedFile($owner, 0, 'mind', 'mind');
        FileContent::createInstance([
            'fid' => $tamperedMindFile->id,
            'content' => ['type' => 'mind', 'url' => $escapeMindRelative],
            'text' => '',
            'size' => 10,
            'userid' => $owner->userid,
        ])->save();

        $tamperedMindRes = ManticoreFile::extractFileContentPaginated($tamperedMindFile);
        $this->assertArrayHasKey('error', $tamperedMindRes);
        $this->assertArrayNotHasKey('content', $tamperedMindRes);

        $tamperedDrawioFile = $this->makeSharedFile($owner, 0, 'drawio', 'drawio');
        FileContent::createInstance([
            'fid' => $tamperedDrawioFile->id,
            'content' => ['type' => 'drawio', 'url' => 'uploads/../../.env'],
            'text' => '',
            'size' => 10,
            'userid' => $owner->userid,
        ])->save();

        $tamperedDrawioRes = ManticoreFile::extractFileContentPaginated($tamperedDrawioFile);
        $this->assertArrayHasKey('error', $tamperedDrawioRes);
        $this->assertArrayNotHasKey('content', $tamperedDrawioRes);
    }

    public function test_guest_access_disabled_blocks_anonymous_content_and_office_token_while_allowing_guest_enabled_and_authenticated_access(): void
    {
        // CI 干净环境未安装 OnlyOffice 插件：临时补齐最小 config.yml 以便完整覆盖 word 类型的 content 下载与 JWT 签发链路
        $officeCfgDir = base_path('docker/appstore/config/office');
        $officeCfgFile = $officeCfgDir . '/config.yml';
        $createdOfficeCfgFile = false;
        $createdOfficeCfgDir = false;
        if (!is_file($officeCfgFile)) {
            if (!is_dir($officeCfgDir)) {
                mkdir($officeCfgDir, 0775, true);
                $createdOfficeCfgDir = true;
            }
            file_put_contents($officeCfgFile, "status: installed\ninstall_version: \"10.0.1\"\n");
            $createdOfficeCfgFile = true;
            RequestContext::clean();
        }

        try {
            $encrypt = Base::generatePassword(6);
            $owner = User::createInstance([
                'email' => uniqid('guest_owner_', true) . '@test.local',
                'encrypt' => $encrypt,
                'password' => Doo::md5s('TestPass123!', $encrypt),
                'nickname' => 'guest_owner',
                'identity' => ['normal'],
                'bot' => 0,
            ]);
            $owner->save();

            $ownerToken = User::generateToken($owner, true);
            $this->cacheKeysToClean[] = UserDevice::ck(md5($ownerToken));
            $owner->refresh();

            // 准备真实落盘的私有文档与 Office 文件（均关闭 guest_access=0）
            $docRelative = $this->uploadRelativeDir . '/private_doc.md';
            file_put_contents(public_path($docRelative), '# Private Document');

            $docFile = $this->makeSharedFile($owner, 0, 'document', 'md');
            FileContent::createInstance([
                'fid' => $docFile->id,
                'content' => ['type' => 'md', 'url' => $docRelative],
                'text' => 'Private Document',
                'size' => filesize(public_path($docRelative)),
                'userid' => $owner->userid,
            ])->save();
            $docLink = FileLink::generateLink($docFile->id, $owner->userid);
            $docCode = $docLink['code'];

            $officeRelative = $this->uploadRelativeDir . '/private_office.docx';
            file_put_contents(public_path($officeRelative), 'PK-dummy-docx-stream');

            $officeFile = $this->makeSharedFile($owner, 0, 'word', 'docx');
            FileContent::createInstance([
                'fid' => $officeFile->id,
                'content' => ['url' => $officeRelative],
                'text' => '',
                'size' => filesize(public_path($officeRelative)),
                'userid' => $owner->userid,
            ])->save();
            $officeLink = FileLink::generateLink($officeFile->id, $owner->userid);
            $officeCode = $officeLink['code'];

            // 1. guest_access=0 时，匿名游客直调 content（浏览/下载/only_update_at）全部被拒（ret=-1）
            $this->get('/api/file/content?id=' . urlencode($docCode))
                ->assertOk()
                ->assertJsonPath('ret', -1);

            $this->get('/api/file/content?id=' . urlencode($docCode) . '&down=yes')
                ->assertOk()
                ->assertJsonPath('ret', -1);

            $this->get('/api/file/content?id=' . urlencode($officeCode) . '&only_update_at=yes')
                ->assertOk()
                ->assertJsonPath('ret', -1);

            // 2. guest_access=0 时，匿名游客直调 office/token 企图获取只读 JWT 被拒（ret=-1）
            $guestPrivateOfficeConfig = [
                'document' => [
                    'fileType' => 'docx',
                    'title' => 'private.docx',
                    'key' => 'docx-' . $officeFile->id . '-1700000000',
                    'url' => 'http://nginx/api/file/content/?id=' . $officeCode . '&token=',
                ],
                'editorConfig' => [
                    'mode' => 'view',
                    'lang' => 'zh',
                    'callbackUrl' => null,
                ],
            ];
            $this->postJson('/api/file/office/token', ['config' => $guestPrivateOfficeConfig])
                ->assertOk()
                ->assertJsonPath('ret', -1);

            // 3. 登录且有权限的用户编辑/下载私有文件（guest_access=0）完全不受影响：
            // 3a. 签发编辑态 Office JWT（含 callbackUrl）
            $ownerEditConfig = [
                'document' => [
                    'fileType' => 'docx',
                    'title' => 'private.docx',
                    'key' => 'docx-' . $officeFile->id . '-1700000001',
                    'url' => 'http://nginx/api/file/content/?id=' . $officeFile->id . '&token=' . rawurlencode($ownerToken),
                ],
                'editorConfig' => [
                    'mode' => 'edit',
                    'lang' => 'zh',
                    'callbackUrl' => 'http://nginx/api/file/content/office?id=' . $officeFile->id . '&dootask-token=' . rawurlencode($ownerToken),
                ],
            ];
            $editTokenRes = $this->withHeaders(['token' => $ownerToken])
                ->postJson('/api/file/office/token', ['config' => $ownerEditConfig])
                ->assertOk()
                ->assertJsonPath('ret', 1);
            $this->assertNotEmpty($editTokenRes->json('data.token'));

            // 3b. 模拟 OnlyOffice DocumentServer 携带 query token 回拉私有文件流（按数字 ID）
            $officePull = $this->get('/api/file/content/?id=' . $officeFile->id . '&token=' . rawurlencode($ownerToken));
            $officePull->assertOk();
            $this->assertInstanceOf(BinaryFileResponse::class, $officePull->baseResponse);

            // 3c. 已登录用户通过分享码访问私有文件 content 与签发 Office JWT 同样不受影响
            $this->withHeaders(['token' => $ownerToken])
                ->get('/api/file/content?id=' . urlencode($docCode))
                ->assertOk()
                ->assertJsonPath('ret', 1);

            $codeDownload = $this->get('/api/file/content?id=' . urlencode($docCode) . '&down=yes&token=' . rawurlencode($ownerToken));
            $codeDownload->assertOk();
            $this->assertInstanceOf(BinaryFileResponse::class, $codeDownload->baseResponse);

            $memberShareOfficeConfig = [
                'document' => [
                    'fileType' => 'docx',
                    'title' => 'private.docx',
                    'key' => 'docx-' . $officeFile->id . '-1700000002',
                    'url' => 'http://nginx/api/file/content/?id=' . $officeCode . '&token=' . rawurlencode($ownerToken),
                ],
                'editorConfig' => [
                    'mode' => 'view',
                    'lang' => 'zh',
                    'callbackUrl' => null,
                ],
            ];
            $this->withHeaders(['token' => $ownerToken])
                ->postJson('/api/file/office/token', ['config' => $memberShareOfficeConfig])
                ->assertOk()
                ->assertJsonPath('ret', 1);

            // 4. 开启 guest_access=1 后，匿名游客通过分享码预览/下载/获取只读 Office JWT 均正常放行
            $docFile->guest_access = 1;
            $docFile->save();
            $officeFile->guest_access = 1;
            $officeFile->save();

            $this->get('/api/file/content?id=' . urlencode($docCode))
                ->assertOk()
                ->assertJsonPath('ret', 1);

            $guestDownload = $this->get('/api/file/content?id=' . urlencode($docCode) . '&down=yes');
            $guestDownload->assertOk();
            $this->assertInstanceOf(BinaryFileResponse::class, $guestDownload->baseResponse);

            $guestOfficeRes = $this->postJson('/api/file/office/token', ['config' => $guestPrivateOfficeConfig])
                ->assertOk()
                ->assertJsonPath('ret', 1);
            $this->assertNotEmpty($guestOfficeRes->json('data.token'));
        } finally {
            RequestContext::clean();
            if ($createdOfficeCfgFile && is_file($officeCfgFile)) {
                @unlink($officeCfgFile);
            }
            if ($createdOfficeCfgDir && is_dir($officeCfgDir)) {
                @rmdir($officeCfgDir);
            }
        }
    }

    public function test_attachment_adapter_rejects_url_encoded_null_byte_without_value_error(): void
    {
        $this->assertNull(\App\Module\AiFile\Adapters\AttachmentAdapter::normalizeUploadsPath('uploads/a%00.txt'));
        $this->assertNull(\App\Module\AiFile\Adapters\AttachmentAdapter::normalizeUploadsPath('https://example.test/uploads/a%00.txt'));
        $this->assertNull(\App\Module\AiFile\Adapters\AttachmentAdapter::normalizeUploadsPath("uploads/a\0.txt"));
    }
}
