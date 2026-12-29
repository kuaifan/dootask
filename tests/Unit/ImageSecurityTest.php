<?php

namespace Tests\Unit;

use App\Exceptions\ImagePathHandler;
use App\Module\Base;
use App\Module\Image;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Tests\TestCase;

class ImageSecurityTest extends TestCase
{
    private string $tempDir = '';

    private string $uploadRelativeDir = '';

    /** @var array<int, string> */
    private array $cleanupDirs = [];

    protected function setUp(): void
    {
        parent::setUp();
        $id = 'phpunit_imgsec_' . bin2hex(random_bytes(6));
        $this->tempDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . $id;
        mkdir($this->tempDir, 0775, true);
        $this->cleanupDirs[] = $this->tempDir;

        $this->uploadRelativeDir = 'uploads/tmp/' . $id;
        mkdir(public_path($this->uploadRelativeDir), 0775, true);
        $this->cleanupDirs[] = public_path($this->uploadRelativeDir);
    }

    protected function tearDown(): void
    {
        foreach ($this->cleanupDirs as $dir) {
            if (is_dir($dir)) {
                Base::deleteDirAndFile($dir);
            }
        }
        parent::tearDown();
    }

    /**
     * 生成一张体积大于 5KB 的有效 PNG 图片，确保触发 pngquant 压缩分支。
     */
    private function createTestPng(string $path, int $width = 400, int $height = 300): void
    {
        $img = imagecreatetruecolor($width, $height);
        for ($y = 0; $y < $height; $y += 4) {
            for ($x = 0; $x < $width; $x += 4) {
                $color = imagecolorallocate($img, ($x * 3) % 256, ($y * 5) % 256, (($x + $y) * 7) % 256);
                imagefilledrectangle($img, $x, $y, $x + 3, $y + 3, $color);
            }
        }
        imagepng($img, $path, 0);
        imagedestroy($img);
    }

    public function test_parse_rules_accepts_valid_rules(): void
    {
        $parsed = ImagePathHandler::parseRules('ratio:5,percentage:320x0');
        $this->assertSame([
            ['type' => 'ratio', 'value' => 5.0, 'token' => 'ratio-5'],
            ['type' => 'percentage', 'value' => [320, 0], 'token' => 'percentage-320x0'],
        ], $parsed);

        $altSyntax = ImagePathHandler::parseRules('ratio=1.5&cover=200x200');
        $this->assertSame([
            ['type' => 'ratio', 'value' => 1.5, 'token' => 'ratio-1.5'],
            ['type' => 'cover', 'value' => [200, 200], 'token' => 'cover-200x200'],
        ], $altSyntax);

        $single = ImagePathHandler::parseRules('contain:120x80');
        $this->assertSame([
            ['type' => 'contain', 'value' => [120, 80], 'token' => 'contain-120x80'],
        ], $single);
    }

    public function test_parse_rules_rejects_injection_and_malformed_inputs(): void
    {
        $invalidInputs = [
            '',
            'ratio:5,',
            ',percentage:320x0',
            'percentage:320x0,$(id)',
            'percentage:320x0,;id;',
            'size:100x100,`id`',
            'size:100x100|whoami',
            'size:320x0$(id)',
            'ratio:1;id',
            'ratio:1e2',
            'ratio:0',
            'ratio:101',
            'ratio:-2',
            'size:0x0',
            'size:8193x100',
            'size:100x8193',
            'unknown:100x100',
            'ratio:5:1',
            'percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0,percentage:320x0',
        ];

        foreach ($invalidInputs as $input) {
            $this->assertNull(ImagePathHandler::parseRules($input), "Expected invalid rule to be rejected: {$input}");
        }
    }

    public function test_compress_image_does_not_execute_shell_metacharacters_in_filename(): void
    {
        $markerName = 'should_not_exist';
        $markerPath = $this->tempDir . DIRECTORY_SEPARATOR . $markerName;
        $maliciousName = 'img;$(touch ' . $markerName . ');`touch ' . $markerName . '`.png';
        $imagePath = $this->tempDir . DIRECTORY_SEPARATOR . $maliciousName;
        $this->createTestPng($imagePath);

        $beforeSize = filesize($imagePath);
        $this->assertGreaterThan(5 * 1024, $beforeSize);

        $origCwd = getcwd();
        chdir($this->tempDir);
        try {
            $result = Image::compressImage($imagePath, 80, 5);
        } finally {
            if ($origCwd !== false) {
                chdir($origCwd);
            }
        }

        $this->assertTrue($result);
        $this->assertFileDoesNotExist($markerPath);
        $this->assertLessThan($beforeSize, filesize($imagePath));
        $this->assertStringStartsWith("\x89PNG\r\n\x1a\n", (string) file_get_contents($imagePath));
    }

    public function test_compress_image_skips_pngquant_gracefully_when_proc_open_is_disabled(): void
    {
        $imagePath = $this->tempDir . DIRECTORY_SEPARATOR . 'disabled_proc_open.png';
        $this->createTestPng($imagePath);
        $beforeSize = filesize($imagePath);
        $this->assertGreaterThan(5 * 1024, $beforeSize);

        $script = sprintf(
            'require %s; if (function_exists("proc_open")) { fwrite(STDERR, "proc_open still enabled"); exit(2); } $ok = App\Module\Image::compressImage(%s, 80, 5); echo $ok ? "OK" : "SKIP";',
            var_export(base_path('vendor/autoload.php'), true),
            var_export($imagePath, true)
        );

        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];
        $process = proc_open([PHP_BINARY, '-d', 'disable_functions=proc_open', '-r', $script], $descriptors, $pipes);
        $this->assertIsResource($process);
        fclose($pipes[0]);
        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exitCode = proc_close($process);

        $this->assertSame(0, $exitCode, "Subprocess with disable_functions=proc_open failed: {$stderr}");
        $this->assertContains($stdout, ['OK', 'SKIP']);
        $this->assertFileExists($imagePath);
        $this->assertStringStartsWith("\x89PNG\r\n\x1a\n", (string) file_get_contents($imagePath));
    }

    public function test_render_crops_and_thumbnails_valid_image(): void
    {
        $relativeFile = $this->uploadRelativeDir . '/sample.png';
        $this->createTestPng(public_path($relativeFile), 400, 200);

        $cropDir = public_path('uploads/tmp/crop/' . date('Ym') . '/' . str_replace(['/', '.'], '_', $relativeFile));
        $this->cleanupDirs[] = $cropDir;

        $cropRequest = Request::create('/' . $relativeFile . '/crop/ratio:2,percentage:120x0', 'GET');
        $cropResponse = ImagePathHandler::render($cropRequest);
        $this->assertInstanceOf(BinaryFileResponse::class, $cropResponse);
        $cropFile = $cropResponse->getFile()->getPathname();
        $this->assertFileExists($cropFile);
        $this->assertSame('ratio-2_percentage-120x0.png', basename($cropFile));
        $cropSize = getimagesize($cropFile);
        $this->assertIsArray($cropSize);
        $this->assertSame(120, $cropSize[0]);

        $thumbRequest = Request::create('/' . $relativeFile . '_thumb.png', 'GET');
        $thumbResponse = ImagePathHandler::render($thumbRequest);
        $this->assertInstanceOf(BinaryFileResponse::class, $thumbResponse);
        $thumbFile = $thumbResponse->getFile()->getPathname();
        $this->assertFileExists($thumbFile);
        $this->assertSame('percentage-320x0.png', basename($thumbFile));
    }

    public function test_render_blocks_malicious_crop_rules_and_traversal(): void
    {
        $relativeFile = $this->uploadRelativeDir . '/sample.png';
        $this->createTestPng(public_path($relativeFile), 400, 300);

        $markerName = 'pwned_crop';
        $markerPath = $this->tempDir . DIRECTORY_SEPARATOR . $markerName;
        $cropDir = public_path('uploads/tmp/crop/' . date('Ym') . '/' . str_replace(['/', '.'], '_', $relativeFile));
        $this->cleanupDirs[] = $cropDir;

        // 含 shell 元字符（且不含 '/'，能完整命中 crop 路由正则）的非法裁剪规则必须被拦截
        $origCwd = getcwd();
        chdir($this->tempDir);
        try {
            $attackRequest = Request::create(
                '/' . $relativeFile . '/crop/percentage:320x0,$(touch${IFS}' . $markerName . ')',
                'GET'
            );
            $this->assertNull(ImagePathHandler::render($attackRequest));
        } finally {
            if ($origCwd !== false) {
                chdir($origCwd);
            }
        }
        $this->assertFileDoesNotExist($markerPath);
        $this->assertDirectoryDoesNotExist($cropDir);

        // 路径穿越到 uploads 目录外必须被拦截
        $traversalRequest = Request::create('/uploads/../images/other/imgerr.jpg/crop/percentage:100x0', 'GET');
        $this->assertNull(ImagePathHandler::render($traversalRequest));

        // 非允许图片格式（如 svg）通过 _thumb 触发 Imagick 必须被拦截
        $svgRelative = $this->uploadRelativeDir . '/vector.svg';
        file_put_contents(public_path($svgRelative), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        $svgThumbRequest = Request::create('/' . $svgRelative . '_thumb.png', 'GET');
        $this->assertNull(ImagePathHandler::render($svgThumbRequest));
    }
}
