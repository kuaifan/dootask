<?php

namespace App\Models;

use App\Module\Base;
use App\Module\Timer;
use Illuminate\Database\Eloquent\SoftDeletes;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * App\Models\FileContent
 *
 * @property int $id
 * @property int|null $fid 文件ID
 * @property string|null $content 内容
 * @property string|null $text 内容（主要用于文档类型搜索）
 * @property int|null $size 大小(B)
 * @property int|null $userid 会员ID
 * @property string|null $source 来源：user/ai/ai_rollback
 * @property string|null $summary 修改摘要
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelAppend()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelHidden()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel change($array)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel getKeyValue()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent newModelQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent newQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent onlyTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent query()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel remove()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel saveOrIgnore()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereContent($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereCreatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereDeletedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereFid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereSize($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereText($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereUpdatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent whereUserid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent withTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|FileContent withoutTrashed()
 * @mixin \Eloquent
 */
class FileContent extends AbstractModel
{
    use SoftDeletes;

    /**
     * 强制删除文件内容
     * @return void
     */
    public function forceDeleteContent()
    {
        $this->forceDelete();
        $content = Base::json2array($this->content ?: []);
        if (str_starts_with($content['url'], 'uploads/')) {
            $path = public_path($content['url']);
            if (file_exists($path)) {
                @unlink($path);
            }
        }
    }

    /**
     * 转预览地址
     * @param array $array
     * @return string
     */
    public static function toPreviewUrl($array)
    {
        $fileExt = $array['ext'];
        $fileName = $array['name'];
        $filePath = $array['path'];
        $name = Base::rightDelete($fileName, ".{$fileExt}") . ".{$fileExt}";
        $key = urlencode(Base::urlAddparameter($filePath, [
            'name' => $name,
            'ext' => $fileExt
        ]));
        return Base::fillUrl("online/preview/{$name}?key={$key}&version=" . Base::getVersion() . "&__=" . Timer::msecTime());
    }

    /**
     * 转预览地址
     * @param File $file
     * @param $content
     * @return string
     */
    public static function formatPreview($file, $content)
    {
        $content = Base::json2array($content ?: []);
        $filePath = $content['url'];
        if (in_array($file->type, ['word', 'excel', 'ppt'])) {
            if (empty($content)) {
                $filePath = 'assets/office/empty.' . str_replace(['word', 'excel', 'ppt'], ['docx', 'xlsx', 'pptx'], $file->type);
            }
        }
        return self::toPreviewUrl([
            'ext' => $file->ext,
            'name' => $file->name,
            'path' => $filePath,
        ]);
    }

    /**
     * 获取格式内容（或下载）
     * @param $file
     * @param $content
     * @param $download
     * @param int $versionId 与内容一同读取的历史记录 ID
     * @return array|StreamedResponse
     */
    public static function formatContent($file, $content, $download = false, int $versionId = 0)
    {
        $name = $file->ext ? "{$file->name}.{$file->ext}" : null;
        $content = Base::json2array($content ?: []);
        if (in_array($file->type, ['word', 'excel', 'ppt'])) {
            if (empty($content)) {
                $filePath = public_path('assets/office/empty.' . str_replace(['word', 'excel', 'ppt'], ['docx', 'xlsx', 'pptx'], $file->type));
            } else {
                $filePath = public_path($content['url']);
            }
            return Base::DownloadFileResponse($filePath, $name);
        }
        if (empty($content)) {
            $content = match ($file->type) {
                'document' => [
                    "type" => $file->ext,
                    "content" => "",
                ],
                default => json_decode('{}'),
            };
            abort_if($download, 403, "This file is empty.");
        } else {
            $path = $content['url'];
            if ($file->ext || $file->type === 'code') {
                $res = File::formatFileData([
                    'path' => $path,
                    'ext' => $file->ext,
                    'size' => $file->size,
                    'name' => $file->name,
                ]);
                $content = $res['content'];
            } else {
                $content['preview'] = false;
            }
            if ($download) {
                $filePath = public_path($path);
                abort_if(!isset($filePath),403, "This file not support download.");
                return Base::DownloadFileResponse($filePath, $name);
            }
        }
        return Base::retSuccess('success', ['content' => $content, 'version_id' => $versionId]);
    }

    /**
     * 获取文件访问URL
     * @param int $fileId 文件ID
     * @return string|null 返回完整的文件URL，如果文件无内容则返回null
     */
    public static function getFileUrl($fileId)
    {
        $content = self::whereFid($fileId)->orderByDesc('id')->first();
        if ($content) {
            $contentData = Base::json2array($content->content ?: []);
            if (!empty($contentData['url'])) {
                return Base::fillUrl($contentData['url']);
            }
        }
        return null;
    }

    /**
     * 获取文件内容
     * @param $id
     * @return self|null
     */
    public static function idOrCodeToContent($id)
    {
        $builder = null;
        if (Base::isNumber($id)) {
            $builder = FileContent::whereFid($id);
        } elseif ($id) {
            $fileLink = FileLink::whereCode($id)->first();
            if ($fileLink) {
                $builder = FileContent::whereFid($fileLink->file_id);
            }
        }
        /** @var self $fileContent */
        $fileContent = $builder?->orderByDesc('id')->first();
        if ($fileContent) {
            $fileContent->content = Base::json2array($fileContent->content ?: []);
        }
        return $fileContent;
    }
}
