<?php

namespace App\Services\FileSystem;

use App\Exceptions\ApiException;
use App\Models\File;
use App\Models\FileContent;
use App\Models\User;
use App\Module\Base;
use Illuminate\Support\Facades\DB;

class FileVersionService
{
    public function save(User $user, int $fileId, string|array $content, ?int $baseVersionId): FileContent
    {
        return $this->append($user, $fileId, $baseVersionId, function (File $file) use ($content) {
            $data = Base::json2array($content);
            $text = '';
            switch ($file->type) {
                case 'document':
                    $raw = $this->saveImages($file->id, $data['content']);
                    $text = strip_tags($raw);
                    $file->ext = $data['type'] === 'md' ? 'md' : 'text';
                    break;
                case 'drawio':
                    $raw = $data['xml'];
                    $file->ext = 'drawio';
                    break;
                case 'mind':
                    $raw = Base::array2json($content);
                    $file->ext = 'mind';
                    break;
                case 'txt':
                case 'code':
                    $raw = $data['content'];
                    break;
                default:
                    throw new ApiException('参数错误');
            }

            $path = "uploads/file/{$file->type}/" . date('Ym') . "/{$file->id}/" . md5($raw);
            $save = public_path($path);
            Base::makeDir(dirname($save));
            if (file_put_contents($save, $raw) !== strlen($raw)) {
                throw new ApiException('保存文件失败');
            }
            return FileContent::createInstance([
                'fid' => $file->id,
                'content' => ['type' => $file->ext, 'url' => $path],
                'text' => $text,
                'size' => strlen($raw),
            ]);
        });
    }

    public function restore(User $user, int $fileId, int $historyId, ?int $baseVersionId): FileContent
    {
        return $this->append($user, $fileId, $baseVersionId, function (File $file) use ($historyId) {
            $history = FileContent::whereFid($file->id)->whereId($historyId)->first();
            if (!$history) {
                throw new ApiException('历史数据不存在或已被删除');
            }
            return $history->replicate();
        });
    }

    /**
     * 保存、还原与 AI 写入锁定同一文件行，空白文件还没有可锁定的历史记录。
     * @param callable(File): FileContent $create
     */
    private function append(User $user, int $fileId, ?int $baseVersionId, callable $create): FileContent
    {
        [$file, $content] = DB::transaction(function () use ($user, $fileId, $baseVersionId, $create) {
            $file = File::whereId($fileId)->lockForUpdate()->first();
            if (!$file) {
                throw new ApiException('文件不存在或已被删除');
            }
            File::permissionFind($fileId, $user, 1);
            File::isNeedInstallApp($file->type);

            if ($baseVersionId !== null) {
                $currentId = (int) FileContent::whereFid($fileId)->orderByDesc('id')->value('id');
                if ($baseVersionId !== $currentId) {
                    throw new ApiException('文件已被更新，请重新读取最新版本后再修改', [
                        'code' => 'version_conflict',
                        'base_version_id' => $baseVersionId,
                        'current_version_id' => $currentId,
                    ], 0, false);
                }
            }

            $content = $create($file);
            $content->userid = $user->userid;
            $content->save();
            $file->size = $content->size;
            $file->updated_at = now();
            $file->save();
            return [$file, $content];
        });

        $file->pushMsg('content', ['id' => $fileId, 'version_id' => $content->id]);
        return $content;
    }

    private function saveImages(int $fileId, string $html): string
    {
        preg_match_all('/<img\s+src="data:image\/(png|jpg|jpeg|webp);base64,(.*?)"/s', $html, $matches);
        foreach ($matches[2] as $key => $image) {
            $path = "uploads/file/document/" . date('Ym') . "/{$fileId}/attached/";
            Base::makeDir(public_path($path));
            $path .= md5($image) . '.' . $matches[1][$key];
            if (Base::saveContentImage(public_path($path), base64_decode($image))) {
                [$width, $height] = getimagesize(public_path($path));
                $html = str_replace($matches[0][$key], '<img src="' . Base::fillUrl($path) . '" original-width="' . $width . '" original-height="' . $height . '"', $html);
            }
        }
        return $html;
    }
}
