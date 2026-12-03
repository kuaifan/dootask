<?php

namespace Tests\Unit;

use App\Models\File;
use PHPUnit\Framework\TestCase;

class FileCodeTypeTest extends TestCase
{
    public function test_extension_based_code_files(): void
    {
        $this->assertTrue(File::isCodeFile('ts', 'main'));
        $this->assertTrue(File::isCodeFile('PHP', 'index'));
        $this->assertTrue(File::isCodeFile('conf', 'nginx'));
        $this->assertFalse(File::isCodeFile('pdf', 'doc'));
    }

    public function test_extensionless_common_code_filenames(): void
    {
        $this->assertTrue(File::isCodeFile('', 'Dockerfile'));
        $this->assertTrue(File::isCodeFile('', 'Makefile'));
        $this->assertTrue(File::isCodeFile('', 'GNUmakefile'));
        $this->assertTrue(File::isCodeFile('', 'Gemfile'));
        $this->assertTrue(File::isCodeFile('', '.bashrc'));
        $this->assertTrue(File::isCodeFile('', '.gitignore'));
    }

    public function test_extensionless_non_code_filenames_are_not_matched(): void
    {
        $this->assertFalse(File::isCodeFile('', 'README'));
        $this->assertFalse(File::isCodeFile('', 'pdf'));
        $this->assertFalse(File::isCodeFile('', ''));
    }
}
