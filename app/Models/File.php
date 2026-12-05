<?php

namespace App\Models;

use Request;
use App\Module\Apps;
use App\Module\Base;
use App\Tasks\PushTask;
use App\Tasks\ManticoreSyncTask;
use App\Observers\AbstractObserver;
use App\Exceptions\ApiException;
use Illuminate\Support\Facades\DB;
use Hhxsv5\LaravelS\Swoole\Task\Task;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * App\Models\File
 *
 * @property int $id
 * @property int|null $pid 上级ID
 * @property string|null $pids 上级ID递归
 * @property int|null $cid 复制ID
 * @property string|null $name 名称
 * @property string|null $type 类型
 * @property string|null $ext 后缀名
 * @property int|null $size 大小(B)
 * @property int|null $userid 拥有者ID
 * @property int|null $share 是否共享
 * @property int|null $guest_access 是否允许游客访问
 * @property int|null $pshare 所属分享ID
 * @property int|null $created_id 创建者
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelAppend()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelHidden()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel change($array)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel getKeyValue()
 * @method static \Illuminate\Database\Eloquent\Builder|File newModelQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|File newQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|File onlyTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|File query()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel remove()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel saveOrIgnore()
 * @method static \Illuminate\Database\Eloquent\Builder|File searchByKeyword(string $keyword)
 * @method static \Illuminate\Database\Eloquent\Builder|File sharedToUser(int $userid)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereCid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereCreatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereCreatedId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereDeletedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereExt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereGuestAccess($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereName($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File wherePid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File wherePids($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File wherePshare($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereShare($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereSize($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereType($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereUpdatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File whereUserid($value)
 * @method static \Illuminate\Database\Eloquent\Builder|File withTrashed()
 * @method static \Illuminate\Database\Eloquent\Builder|File withoutTrashed()
 * @mixin \Eloquent
 */
class File extends AbstractModel
{
    use SoftDeletes;

    /**
     * 文件文件
     */
    const codeExt = [
        'txt',
        'htaccess', 'htgroups', 'htpasswd', 'conf', 'bat', 'cmd', 'cpp', 'c', 'cc', 'cxx', 'h', 'hh', 'hpp', 'ino', 'cs', 'css',
        'dockerfile', 'go', 'golang', 'html', 'htm', 'xhtml', 'vue', 'we', 'wpy', 'java', 'js', 'jsm', 'jsx', 'json', 'jsp', 'less', 'lua', 'makefile', 'gnumakefile',
        'ocamlmakefile', 'make', 'mysql', 'nginx', 'ini', 'cfg', 'prefs', 'm', 'mm', 'pl', 'pm', 'p6', 'pl6', 'pm6', 'pgsql', 'php',
        'inc', 'phtml', 'shtml', 'php3', 'php4', 'php5', 'phps', 'phpt', 'aw', 'ctp', 'module', 'ps1', 'py', 'r', 'rb', 'ru', 'gemspec', 'rake', 'guardfile', 'rakefile',
        'gemfile', 'rs', 'sass', 'scss', 'sh', 'bash', 'bashrc', 'sql', 'sqlserver', 'swift', 'ts', 'typescript', 'str', 'vbs', 'vb', 'v', 'vh', 'sv', 'svh', 'xml',
        'rdf', 'rss', 'wsdl', 'xslt', 'atom', 'mathml', 'mml', 'xul', 'xbl', 'xaml', 'yaml', 'yml',
        'asp', 'properties', 'gitignore', 'log', 'bas', 'prg', 'python', 'ftl', 'aspx', 'plist'
    ];

    /**
     * 无扩展名时也按代码文件处理的常见文件名（小写、去掉前导点）
     */
    const codeFileNames = [
        'dockerfile', 'makefile', 'gnumakefile', 'ocamlmakefile',
        'guardfile', 'rakefile', 'gemfile',
        'bashrc', 'htaccess', 'htgroups', 'htpasswd', 'gitignore',
    ];

    /**
     * 判断是否为支持代码编辑的文件（有扩展名看扩展名，无扩展名看常见文件名）
     */
    public static function isCodeFile(?string $ext, ?string $name = ''): bool
    {
        $ext = strtolower(trim((string) $ext));
        if ($ext !== '') {
            return in_array($ext, self::codeExt, true);
        }
        $base = strtolower(ltrim(trim((string) $name), '.'));
        return $base !== '' && in_array($base, self::codeFileNames, true);
    }

    /**
     * office文件
     */
    const officeExt = [
        // 文本文件
        'doc', 'docx',    // Microsoft Word 文档
        'dot', 'dotx',    // Word 模板
        'odt',            // OpenDocument 文本格式
        'ott',            // OpenDocument 文本模板
        'rtf',            // 富文本格式

        // 电子表格
        'xls', 'xlsx',    // Microsoft Excel 电子表格
        'xlsm',           // Excel 含宏的工作簿
        'xlt', 'xltx',    // Excel 模板
        'ods',            // OpenDocument 电子表格格式
        'ots',            // OpenDocument 电子表格模板
        'csv',            // 逗号分隔值
        'tsv',            // 制表符分隔值

        // 演示文稿
        'ppt', 'pptx',    // Microsoft PowerPoint 演示文稿
        'pps', 'ppsx',    // PowerPoint 幻灯片放映
        'pot', 'potx',    // PowerPoint 模板
        'odp',            // OpenDocument 演示文稿格式
        'otp',            // OpenDocument 演示文稿模板
    ];

    /**
     * 图片文件
     */
    const imageExt = [
        'jpg', 'jpeg', 'webp', 'png', 'gif', 'bmp'
    ];

    /**
     * 本地媒体文件
     */
    const localExt = [
        'jpg', 'jpeg', 'webp', 'png', 'gif', 'bmp', 'ico', 'raw',
        'tif', 'tiff',
        'mp3', 'wav', 'mp4', 'flv',
        // 'avi', 'mov', 'wmv', 'mkv', '3gp', 'rm',    // 这一排是要转换的，无法使用本地播放
    ];

    /**
     * 压缩包下载大小限制
     */
    const zipMaxSize = 1024 * 1024 * 1024; // 1G

    /**
     * 按关键词搜索文件（Scope）
     * 支持：文件ID（纯数字）、文件名
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param string $keyword 搜索关键词
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeSearchByKeyword($query, string $keyword)
    {
        if (is_numeric($keyword)) {
            return $query->where(function ($q) use ($keyword) {
                $q->where("id", intval($keyword))
                    ->orWhere("name", "like", "%{$keyword}%");
            });
        }
        return $query->where("name", "like", "%{$keyword}%");
    }

    /**
     * 筛选用户可访问的共享文件（Scope）
     * 不包括用户自己的文件，仅返回他人共享给该用户的文件
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $userid 用户ID
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeSharedToUser($query, int $userid)
    {
        return $query->whereIn('pshare', function ($subQuery) use ($userid) {
            $subQuery->select('files.id')
                ->from('files')
                ->join('file_users', 'files.id', '=', 'file_users.file_id')
                ->where('files.userid', '!=', $userid)
                ->where(function ($q) use ($userid) {
                    $q->whereIn('file_users.userid', [0, $userid]);
                });
        });
    }

    /**
     * 获取文件列表
     * @param user $user
     * @param int $pid
     * @param string $type
     * @param bool $isGetparent
     * @param string $scope 板块范围（根目录生效）：mine=仅我的私有文件；shared=共享文件（别人共享给我的+我共享出去的）；all=全部（默认，兼容旧调用）
     * @return array
     */
    public function getFileList($user, int $pid, $type = "all", $isGetparent = true, $scope = "all")
    {
        $permission = 1000;
        $userids = $user->isTemp() ? [$user->userid] : [0, $user->userid];
        //
        if ($pid > 0) {
            // 目录内：按权限返回子级（不区分板块）
            File::permissionFind($pid, $userids, 0, $permission);
            $array = File::wherePid($pid)
                ->when($type == 'dir', function ($q) {
                    $q->whereType('folder');
                })
                ->take(500)->get()->toArray();
            foreach ($array as &$item) {
                $item['permission'] = $permission;
            }
            unset($item);
            // 遍历获取父级
            if ($isGetparent) {
                while ($pid > 0) {
                    $file = File::whereId($pid)->first();
                    if (empty($file)) {
                        break;
                    }
                    $pid = $file->pid;
                    $temp = $file->toArray();
                    $temp['permission'] = $file->getPermission($userids);
                    $array[] = $temp;
                }
            }
            // 去除没有权限的文件
            $isUnset = false;
            foreach ($array as $index1 => $item1) {
                if ($item1['permission'] === -1) {
                    foreach ($array as $index2 => $item2) {
                        if ($item2['pid'] === $item1['id']) {
                            $array[$index2]['pid'] = 0;
                        }
                    }
                    $isUnset = true;
                    unset($array[$index1]);
                }
            }
            if ($isUnset) {
                $array = array_values($array);
            }
        } else {
            // 根目录：按板块拆分
            $array = [];
            // 我的文件：我拥有的全部（含已共享出去的），mine 与 all 一致
            if ($scope === 'mine' || $scope === 'all') {
                $mine = File::wherePid(0)
                    ->whereUserid($user->userid)
                    ->when($type == 'dir', function ($q) {
                        $q->whereType('folder');
                    })
                    ->take(500)->get()->toArray();
                foreach ($mine as &$item) {
                    $item['permission'] = $permission;
                }
                unset($item);
                $array = array_merge($array, $mine);
            }
            // 共享文件
            if ($scope === 'shared' || $scope === 'all') {
                // 别人共享给我的
                DB::statement("SET SQL_MODE=''");
                $pre = DB::connection()->getTablePrefix();
                $list = File::select(["files.*", DB::raw("MAX({$pre}file_users.permission) as permission")])
                    ->join('file_users', 'files.id', '=', 'file_users.file_id')
                    ->where('files.userid', '!=', $user->userid)
                    ->whereIn('file_users.userid', $userids)
                    ->groupBy('files.id')
                    ->take(100)
                    ->when($type == 'dir', function ($q) {
                        $q->where('files.type', 'folder');
                    })
                    ->get();
                if ($list->isNotEmpty()) {
                    foreach ($list as $file) {
                        $temp = $file->toArray();
                        $temp['pid'] = 0;
                        $array[] = $temp;
                    }
                }
                // 我共享出去的（仅 shared 板块补充；all 板块已包含在“我的文件”里）
                if ($scope === 'shared') {
                    $mineShared = File::wherePid(0)
                        ->whereUserid($user->userid)
                        ->where('share', 1)
                        ->when($type == 'dir', function ($q) {
                            $q->whereType('folder');
                        })
                        ->take(500)->get()->toArray();
                    foreach ($mineShared as &$item) {
                        $item['permission'] = $permission;
                    }
                    unset($item);
                    $array = array_merge($array, $mineShared);
                }
            }
        }
        // 图片直接返回预览地址
        foreach ($array as &$item) {
            $item = File::handleImageUrl($item);
        }
        return $array;
    }

    /**
     * 保存文件内容（上传文件）
     * @param user $user
     * @param int $pid
     * @param string $webkitRelativePath
     * @param bool $overwrite
     * @return array
     */
    public function contentUpload($user, int $pid, $webkitRelativePath, $overwrite = false)
    {
        [$pid, $userid, $addItem] = $this->contentUploadPrep($user, $pid, $webkitRelativePath);
        $data = Base::upload([
            "file" => Request::file('files'),
            "type" => 'more',
            "autoThumb" => false,
            "path" => 'uploads/tmp/file/' . date("Ym") . '/',
            "quality" => true,
        ]);
        if (Base::isError($data)) {
            throw new ApiException($data['msg']);
        }
        return $this->contentUploadCommit($user, $userid, $pid, $data['data'], $addItem, $webkitRelativePath, null, $overwrite);
    }

    /**
     * 与 contentUpload 同一入库链路，但接收已落盘的本地文件而非 Request 上传文件。
     * 供分片上传 merge 阶段调用。
     *
     * @param user $user
     * @param int $pid
     * @param string $localPath 合并后的完整文件绝对路径
     * @param string $originalName 原始文件名（含扩展名）
     * @param string $webkitRelativePath
     * @param string|null $hash 文件 md5，用于秒传索引
     * @param bool $overwrite
     * @return array
     */
    public function contentUploadFromPath($user, int $pid, string $localPath, string $originalName, $webkitRelativePath, $hash = null, $overwrite = false)
    {
        [$pid, $userid, $addItem] = $this->contentUploadPrep($user, $pid, $webkitRelativePath);
        $data = Base::uploadFromPath([
            "path_local" => $localPath,
            "name" => $originalName,
            "type" => 'more',
            "autoThumb" => false,
            "path" => 'uploads/tmp/file/' . date("Ym") . '/',
            "quality" => true,
        ]);
        if (Base::isError($data)) {
            throw new ApiException($data['msg']);
        }
        return $this->contentUploadCommit($user, $userid, $pid, $data['data'], $addItem, $webkitRelativePath, $hash, $overwrite);
    }

    /**
     * 上传前置：权限/计数校验 + webkitRelativePath 拆出来的中间文件夹创建。
     * 失败抛 ApiException；成功返回 [最终 pid, 拥有者 userid, 已创建的中间文件夹列表]。
     *
     * @param user   $user
     * @param int    $pid
     * @param string $webkitRelativePath
     * @return array{0:int, 1:int, 2:array}
     */
    public function contentUploadPrep($user, int $pid, $webkitRelativePath): array
    {
        $userid = $user->userid;
        if ($pid > 0) {
            if (File::wherePid($pid)->count() >= 300) {
                throw new ApiException('每个文件夹里最多只能创建300个文件或文件夹');
            }
            $row = File::permissionFind($pid, $user, 1);
            $userid = $row->userid;
        } else {
            if (File::whereUserid($user->userid)->wherePid(0)->count() >= 300) {
                throw new ApiException('每个文件夹里最多只能创建300个文件或文件夹');
            }
        }
        $dirs = explode("/", $webkitRelativePath);
        $addItem = [];
        while (count($dirs) > 1) {
            $dirName = array_shift($dirs);
            if ($dirName) {
                AbstractModel::transaction(function () use ($dirName, $user, $userid, &$pid, &$addItem) {
                    $dirRow = File::wherePid($pid)->whereType('folder')->whereName($dirName)->lockForUpdate()->first();
                    if (empty($dirRow)) {
                        $dirRow = File::createInstance([
                            'pid' => $pid,
                            'type' => 'folder',
                            'name' => $dirName,
                            'userid' => $userid,
                            'created_id' => $user->userid,
                        ]);
                        $dirRow->handleDuplicateName();
                        if (!$dirRow->saveBeforePP()) {
                            throw new ApiException('创建文件夹失败');
                        }
                        $addItem[] = File::find($dirRow->id);
                    }
                    $pid = $dirRow->id;
                });
                foreach ($addItem as $tmpRow) {
                    $tmpRow->pushMsg('add', $tmpRow);
                }
            }
        }
        return [$pid, $userid, $addItem];
    }

    /**
     * 上传后置：ext → type 映射 + File 记录创建 + uploadMove + FileContent 入库。
     *
     * @param user   $user
     * @param int    $userid             目标文件拥有者
     * @param int    $pid
     * @param array  $data               Base::upload/uploadFromPath 返回的 data 部分
     * @param array  $addItem            prep 阶段累积的中间文件夹
     * @param string $webkitRelativePath
     * @param string|null $hash          可选，写入 files.hash（秒传索引）
     * @param bool   $overwrite
     * @return array{data: array, addItem: array}
     */
    private function contentUploadCommit($user, int $userid, int $pid, array $data, array $addItem, $webkitRelativePath, $hash, bool $overwrite): array
    {
        $type = match ($data['ext']) {
            'text', 'md', 'markdown' => 'document',
            'drawio' => 'drawio',
            'mind' => 'mind',
            'doc', 'docx', 'dot', 'dotx', 'odt', 'ott', 'rtf' => "word",
            'xls', 'xlsx', 'xlsm', 'xlt', 'xltx', 'ods', 'ots', 'csv', 'tsv' => "excel",
            'ppt', 'pptx', 'pps', 'ppsx', 'pot', 'potx', 'odp', 'otp'  => "ppt",
            'wps' => "wps",
            'jpg', 'jpeg', 'webp', 'png', 'gif', 'bmp', 'ico', 'raw', 'svg' => "picture",
            'rar', 'zip', 'jar', '7-zip', 'tar', 'gzip', '7z', 'gz', 'apk', 'dmg' => "archive",
            'tif', 'tiff' => "tif",
            'dwg', 'dxf' => "cad",
            'ofd' => "ofd",
            'pdf' => "pdf",
            'txt' => "txt",
            'htaccess', 'htgroups', 'htpasswd', 'conf', 'bat', 'cmd', 'cpp', 'c', 'cc', 'cxx', 'h', 'hh', 'hpp', 'ino', 'cs', 'css',
            'dockerfile', 'go', 'golang', 'html', 'htm', 'xhtml', 'vue', 'we', 'wpy', 'java', 'js', 'jsm', 'jsx', 'json', 'jsp', 'less', 'lua', 'makefile', 'gnumakefile',
            'ocamlmakefile', 'make', 'mysql', 'nginx', 'ini', 'cfg', 'prefs', 'm', 'mm', 'pl', 'pm', 'p6', 'pl6', 'pm6', 'pgsql', 'php',
            'inc', 'phtml', 'shtml', 'php3', 'php4', 'php5', 'phps', 'phpt', 'aw', 'ctp', 'module', 'ps1', 'py', 'r', 'rb', 'ru', 'gemspec', 'rake', 'guardfile', 'rakefile',
            'gemfile', 'rs', 'sass', 'scss', 'sh', 'bash', 'bashrc', 'sql', 'sqlserver', 'swift', 'ts', 'typescript', 'str', 'vbs', 'vb', 'v', 'vh', 'sv', 'svh', 'xml',
            'rdf', 'rss', 'wsdl', 'xslt', 'atom', 'mathml', 'mml', 'xul', 'xbl', 'xaml', 'yaml', 'yml',
            'asp', 'properties', 'gitignore', 'log', 'bas', 'prg', 'python', 'ftl', 'aspx', 'plist' => "code",
            'mp3', 'wav', 'mp4', 'flv',
            'avi', 'mov', 'wmv', 'mkv', '3gp', 'rm' => "media",
            'xmind' => "xmind",
            'rp' => "axure",
            default => "",
        };
        if ($type === '' && self::isCodeFile($data['ext'] ?? '', $data['name'] ?? '')) {
            $type = 'code';
        }
        if ($data['ext'] == 'markdown') {
            $data['ext'] = 'md';
        }
        $params = [
            'pid' => $pid,
            'name' => Base::rightDelete($data['name'], '.' . $data['ext']),
            'type' => $type,
            'ext' => $data['ext'],
            'userid' => $userid,
            'created_id' => $user->userid,
        ];
        $file = null;
        if ($overwrite) {
            $file = self::wherePid($params['pid'])->whereExt($params['ext'])->whereName($params['name'])->first();
        }
        if (!$file) {
            $overwrite = false;
            $file = File::createInstance($params);
            $file->handleDuplicateName();
        }
        return AbstractModel::transaction(function () use ($overwrite, $addItem, $webkitRelativePath, $type, $user, $data, $file, $hash) {
            // $data['size'] 是保留两位小数的 KB，乘回字节有误差，优先取真实字节数
            $file->size = is_file($data['file'] ?? '') ? filesize($data['file']) : $data['size'] * 1024;
            if ($hash) {
                $file->hash = $hash;
            }
            $file->saveBeforePP();
            $data = Base::uploadMove($data, "uploads/file/" . $file->type . "/" . date("Ym") . "/" . $file->id . "/");
            $content = [
                'from' => '',
                'type' => $type,
                'ext' => $data['ext'],
                'url' => $data['path'],
            ];
            if (isset($data['width'])) {
                $content['width'] = $data['width'];
                $content['height'] = $data['height'];
            }
            FileContent::createInstance([
                'fid' => $file->id,
                'content' => $content,
                'text' => '',
                'size' => $file->size,
                'userid' => $user->userid,
            ])->save();
            $tmpRow = File::find($file->id);
            $tmpRow->pushMsg('add', $tmpRow);
            $row = File::handleImageUrl($tmpRow->toArray());
            $row['full_name'] = $webkitRelativePath ?: ($row['name'] . '.' . $row['ext']);
            $row['overwrite'] = $overwrite ? 1 : 0;
            $addItem[] = $row;
            return ['data' => $row, 'addItem' => $addItem];
        });
    }

    /**
     * 是否有访问权限
     * @param array $userids
     * @return int -1:没有权限，0:访问权限，1:读写权限，1000:所有者或创建者
     */
    public function getPermission(array $userids)
    {
        $validUserIds = array_filter($userids);
        if (in_array($this->userid, $validUserIds) || in_array($this->created_id, $validUserIds)) {
            // ① 自己的文件夹 或 自己创建的文件夹
            return 1000;
        }
        $row = $this->getShareInfo();
        if ($row) {
            $fileUser = FileUser::whereFileId($row->id)->whereIn('userid', $userids)->orderByDesc('permission')->first();
            if ($fileUser) {
                // ② 在指定共享成员内
                return $fileUser->permission;
            }
        }
        return -1;
    }

    /**
     * 获取共享数据（含自身）
     * @return $this|null
     */
    public function getShareInfo()
    {
        if ($this->share) {
            return $this;
        }
        $pid = $this->pid;
        while ($pid > 0) {
            $row = self::whereId($pid)->first();
            if (empty($row)) {
                break;
            }
            if ($row->share) {
                return $row;
            }
            $pid = $row->pid;
        }
        return null;
    }

    /**
     * 是否处于共享文件夹内（不含自身）
     * @return File|false
     */
    public function isNnShare()
    {
        $pid = $this->pid;
        while ($pid > 0) {
            $row = self::whereId($pid)->first();
            if (empty($row)) {
                break;
            }
            if ($row->share) {
                return $row;
            }
            $pid = $row->pid;
        }
        return false;
    }

    /**
     * 目录内是否存在共享文件或文件夹
     * @return bool
     */
    public function isSubShare()
    {
        return $this->type == 'folder' && File::where("pids", "like", "%,{$this->id},%")->whereShare(1)->exists();
    }

    /**
     * 设置/关闭 共享（同时遍历取消里面的共享）
     * @param $share
     * @return bool
     */
    public function updataShare($share = null)
    {
        if ($share === null) {
            $share = FileUser::whereFileId($this->id)->count() == 0 ? 0 : 1;
        }
        if ($this->share != $share) {
            AbstractModel::transaction(function () use ($share) {
                $this->share = $share;
                $this->pshare = $share ? $this->id : 0;
                $this->save();
                File::where("pids", "like", "%,{$this->id},%")->update(['pshare' => $share ? $this->id : 0]);
                if ($share === 0) {
                    FileUser::deleteFileAll($this->id, $this->userid);
                }
                $list = self::wherePid($this->id)->get();
                if ($list->isNotEmpty()) {
                    foreach ($list as $item) {
                        $item->updataShare(0);
                    }
                }
            });
        }
        return true;
    }

    /**
     * 处理重名
     * @return void
     */
    public function handleDuplicateName()
    {
        $builder = self::wherePid($this->pid)->whereUserid($this->userid)->whereExt($this->ext);
        $exist = $builder->clone()->whereName($this->name)->exists();
        if (!$exist) {
            return;    // 未重名，不需要处理
        }
        // 发现重名，自动重命名
        $nextNum = 2;
        if (preg_match("/(.*?)(\s+\(\d+\))*$/", $this->name)) {
            $preName = preg_replace("/(.*?)(\s+\(\d+\))*$/", "$1", $this->name);
            $nextNum = $builder->clone()->where("name", "LIKE", "{$preName}%")->count() + 1;
        }
        $newName = "{$this->name} ({$nextNum})";
        if ($builder->clone()->whereName($newName)->exists()) {
            $nextNum = rand(100, 9999);
            $newName = "{$this->name} ({$nextNum})";
        }
        $this->name = $newName;
    }

    /**
     * 保存前更新pids/pshare
     * @return bool
     */
    public function saveBeforePP()
    {
        $pid = $this->pid;
        $pshare = $this->share ? $this->id : 0;
        $array = [];
        while ($pid > 0) {
            $array[] = $pid;
            $file = self::select(['id', 'pid', 'share'])->find($pid);
            if ($file) {
                $pid = $file->pid;
                if ($file->share) {
                    $pshare = $file->id;
                }
            } else {
                $pid = 0;
            }
        }
        $opids = $this->pids;
        if ($array) {
            $array = array_values(array_reverse($array));
            $this->pids = ',' . implode(',', $array) . ',';
        } else {
            $this->pids = '';
        }
        $this->pshare = $pshare;
        if (!$this->save()) {
            return false;
        }
        // 更新子文件（夹）
        if ($opids != $this->pids) {
            self::wherePid($this->id)->chunkById(100, function ($lists) {
                /** @var self $item */
                foreach ($lists as $item) {
                    $item->saveBeforePP();
                }
            });
        }
        return true;
    }

    /**
     * 遍历删除文件(夹)
     * @return bool
     */
    public function deleteFile()
    {
        AbstractModel::transaction(function () {
            $this->delete();
            $this->pushMsg('delete');
            FileUser::deleteFileAll($this->id);
            FileContent::whereFid($this->id)->delete();
            $list = self::wherePid($this->id)->get();
            if ($list->isNotEmpty()) {
                foreach ($list as $file) {
                    $file->deleteFile();
                }
            }
        });
        return true;
    }

    /**
     * 强制删除文件
     * @return true
     */
    public function forceDeleteFile()
    {
        AbstractModel::transaction(function () {
            $this->forceDelete();
            FileContent::withTrashed()
                ->whereFid($this->id)
                ->orderBy('id')
                ->chunk(500, function ($contents) {
                    /** @var FileContent $content */
                    foreach ($contents as $content) {
                        $content->forceDeleteContent();
                    }
                });
        });
        return true;
    }

    /**
     * 批量更新子文件的 userid 并同步到 Manticore
     * @param int $userid 新的 userid
     * @return int 更新的文件数量
     */
    public function updateChildFilesUserid(int $userid): int
    {
        self::where('pids', 'like', "%,{$this->id},%")->update(['userid' => $userid]);

        // 批量 update 绕过 Observer，手动触发 Manticore 同步
        $childFileIds = self::where('pids', 'like', "%,{$this->id},%")
            ->where('type', '!=', 'folder')
            ->pluck('id')
            ->toArray();
        foreach ($childFileIds as $childFileId) {
            AbstractObserver::taskDeliver(new ManticoreSyncTask('file_sync', ['id' => $childFileId]));
        }
        return count($childFileIds);
    }

    /**
     * 获取文件分享链接
     * @param $userid
     * @param $refresh
     * @return array
     */
    public function getShareLink($userid, $refresh = false)
    {
        if ($this->type == 'folder') {
            throw new ApiException('文件夹不支持分享');
        }
        return FileLink::generateLink($this->id, $userid, $refresh);
    }

    /**
     * 获取文件名称加后缀
     * @return string|null
     */
    public function getNameAndExt()
    {
        return $this->ext ? "{$this->name}.{$this->ext}" : $this->name;
    }

    /**
     * 推送消息
     * @param $action
     * @param File|null $data   发送内容，默认为[id]
     * @param array $userid     指定会员，默认为可查看文件的人
     */
    public function pushMsg($action, $data = null, $userid = null, bool $ignoreSelf = true)
    {
        if ($data === null) {
            $data = [
                'id' => $this->id
            ];
        }
        //
        $userid = $this->pushUserid($action, $userid);
        if (empty($userid)) {
            return;
        }
        //
        $msg = [
            'type' => 'file',
            'action' => $action,
            'data' => $data,
        ];
        if ($action == 'content') {
            $msg['nickname'] = User::nickname();
            $msg['time'] = time();
        }
        $params = [
            'userid' => $userid,
            'msg' => $msg
        ];
        if ($ignoreSelf) {
            $params['ignoreFd'] = Request::header('fd');
        }
        $task = new PushTask($params, false);
        Task::deliver($task);
    }

    /**
     * 文件推送消息
     * @param $action
     * @param array|null $data   发送内容
     * @param int $userid      会员ID
     */
    public static function pushMsgSimple($action, $data, $userid)
    {
        if (empty($data) || empty($userid)) {
            return;
        }
        $msg = [
            'type' => 'file',
            'action' => $action,
            'data' => $data,
        ];
        $params = [
            'userid' => $userid,
            'msg' => $msg
        ];
        Task::deliver(new PushTask($params));
    }

    /**
     * 获取推送会员
     * @param $action
     * @param $userid
     * @return array|int[]|mixed|null[]
     */
    public function pushUserid($action, $userid = null) {
        $wherePath = "/manage/file";
        if ($userid === null) {
            $array = [$this->userid];
            if ($action == 'add' && $this->pid == 0) {
                return $array;
            }
            if ($action == 'content') {
                $wherePath = "/single/file/{$this->id}";
            } elseif ($this->pid > 0) {
                $wherePath = "/manage/file/{$this->pid}";
            } else {
                $tmpArray = FileUser::whereFileId($this->id)->pluck('userid')->toArray();
                if (empty($tmpArray)) {
                    return $array;
                }
                if (!in_array(0, $tmpArray)) {
                    return $tmpArray;
                }
            }
            $tmpArray = WebSocket::wherePath($wherePath)->pluck('userid')->toArray();
            if (empty($tmpArray)) {
                return $array;
            }
            $array = array_values(array_filter(array_unique(array_merge($array, $tmpArray))));
        } else {
            $array = is_array($userid) ? $userid : [$userid];
            if (in_array(0, $array)) {
                return WebSocket::wherePath($wherePath)->pluck('userid')->toArray();
            }
        }
        return $array;
    }

    /**
     * code获取文件ID、名称
     * @param $code
     * @return File|null
     */
    public static function code2IdName($code) {
        $arr = explode(",", base64_decode($code));
        if (empty($arr)) {
            return null;
        }
        $fileId = intval($arr[0]);
        if (empty($fileId)) {
            return null;
        }
        return File::select(['id', 'name'])->find($fileId);
    }


    /**
     * 处理返回图片地址
     * @param array $item
     * @return array
     */
    public static function handleImageUrl($item)
    {
        if (in_array($item['ext'], self::imageExt) ) {
            $content = Base::json2array(FileContent::whereFid($item['id'])->orderByDesc('id')->value('content'));
            if ($content) {
                $item['image_url'] = Base::fillUrl($content['url']);
                $item['image_width'] = intval($content['width']);
                $item['image_height'] = intval($content['height']);
            }
        }
        return $item;
    }

    /**
     * 获取文件并检测权限
     * @param int $id
     * @param User|array|int $user      要求权限的用户，如：[0, 1]
     * @param int $limit                要求权限: 0-访问权限、1-读写权限、1000-所有者或创建者
     * @param int $permission
     * @return File
     */
    public static function permissionFind($id, $user, int $limit = 0, int &$permission = -1)
    {
        $file = File::find(intval($id));
        if (empty($file)) {
            throw new ApiException('文件不存在或已被删除');
        }
        //
        if ($user instanceof User) {
            $userids = $user->isTemp() ? [$user->userid] : [0, $user->userid];
        } else {
            $userids = is_array($user) ? $user : [$user];
        }
        $permission = $file->getPermission($userids);
        if ($permission < $limit) {
            $msg = match ($limit) {
                1000 => '仅限所有者或创建者操作',
                1 => '没有修改写入权限',
                default => '没有查看访问权限',
            };
            throw new ApiException($msg);
        }
        return $file;
    }

    /**
     * 格式化内容数据
     * @param array $data [path, size, ext, name]
     * @return array
     */
    public static function formatFileData(array $data)
    {
        $fileName = $data['name'];
        $filePath = $data['path'];
        $fileSize = $data['size'];
        $fileExt = $data['ext'];
        $publicPath = public_path($filePath);
        //
        switch ($fileExt) {
            case 'md':
            case 'text':
                // 文本
                $data['content'] = [
                    'type' => $fileExt,
                    'content' => file_get_contents($publicPath) ?: 'Content deleted',
                ];
                $data['file_mode'] = $fileExt;
                break;

            case 'drawio':
                // 图表
                $data['content'] = [
                    'xml' => file_get_contents($publicPath)
                ];
                $data['file_mode'] = $fileExt;
                break;

            case 'mind':
                // 思维导图
                $data['content'] = Base::json2array(file_get_contents($publicPath));
                $data['file_mode'] = $fileExt;
                break;

            default:
                if (self::isCodeFile($fileExt, $fileName) && $fileSize < 2 * 1024 * 1024)
                {
                    // 文本预览，限制2M内的文件
                    $data['content'] = [
                        'content' => file_get_contents($publicPath) ?: 'Content deleted',
                    ];
                    $data['file_mode'] = 'code';
                }
                elseif (in_array($fileExt, File::officeExt))
                {
                    // office预览
                    $data['content'] = json_decode('{}');
                    $data['file_mode'] = 'office';
                }
                else
                {
                    // 其他预览
                    $name = Base::rightDelete($fileName, ".{$fileExt}") . ".{$fileExt}";
                    $data['content'] = [
                        'preview' => true,
                        'name' => $name,
                        'key' => urlencode(Base::urlAddparameter($filePath, [
                            'name' => $name,
                            'ext' => $fileExt
                        ])),
                    ];
                    $data['file_mode'] = 'preview';
                }
                break;
        }
        return $data;
    }

    /**
     * 移交文件
     * @param $originalUserid
     * @param $newUserid
     * @return void
     */
    public static function transfer($originalUserid, $newUserid)
    {
        if (!self::whereUserid($originalUserid)->exists()) {
            return;
        }

        // 创建一个文件夹存放移交的文件
        $name = User::userid2nickname($originalUserid) ?: ('ID:' . $originalUserid);
        $file = File::createInstance([
            'pid' => 0,
            'name' => "【{$name}】移交的文件",
            'type' => "folder",
            'ext' => "",
            'userid' => $newUserid,
            'created_id' => 0,
        ]);
        $file->handleDuplicateName();
        $file->saveBeforePP();

        // 移交文件
        self::whereUserid($originalUserid)->chunkById(100, function($list) use ($file, $newUserid) {
            /** @var self $item */
            foreach ($list as $item) {
                if ($item->pid === 0) {
                    $item->pid = $file->id;
                }
                $item->userid = $newUserid;
                $item->saveBeforePP();
            }
        });

        // 移交文件权限
        FileUser::whereUserid($originalUserid)->chunkById(100, function ($list) use ($newUserid) {
            /** @var FileUser $item */
            foreach ($list as $item) {
                $row = FileUser::whereFileId($item->file_id)->whereUserid($newUserid)->first();
                if ($row) {
                    // 已存在则删除原数据，判断改变已存在的数据
                    $row->permission = max($row->permission, $item->permission);
                    $row->save();
                    $item->delete();
                } else {
                    // 不存在则改变原数据
                    $item->userid = $newUserid;
                    $item->save();
                }
            }
        });
    }

    /**
     * 获取文件树并计算文件总大小
     *
     * @param int $fileId
     * @param User $user
     * @param int $permission 0-访问权限、1-读写权限、1000-所有者或创建者
     * @param string $path
     * @param int $totalSize
     * @return object
     */
    public static function getFilesTree(int $fileId, User $user, $permission = 1, $path = '', &$totalSize = 0) {
        $file = File::permissionFind($fileId, $user, $permission);
        $file->path = ltrim($path . '/' . $file->name, '/');
        $file->children = [];
        if ($file->type == 'folder') {
            $files = $file->getFileList($user, $fileId, 'all', false);
            foreach ($files as &$childFile) {
                $childFile['path'] = $file->path . '/' . $childFile['name'];
                if ($childFile['type'] == 'folder') {
                    $childFile['children'] = self::getFilesTree($childFile['id'], $user, $permission, $file->path, $totalSize);
                } else {
                    $totalSize += $childFile['size'];
                }
            }
            $file->children = $files;
        } else {
            $totalSize += $file->size;
        }
        $file->totalSize = $totalSize;
        return $file;
    }

    /**
     * 文件夹文件添加到压缩文件
     *
     * @param \ZipArchive $zip
     * @param object $file
     * @return void
     */
    public static function addFileTreeToZip($zip, $file)
    {
        if ($file->type != 'folder' && $file->name != '') {
            $content = FileContent::whereFid($file->id)->orderByDesc('id')->first();
            $content = Base::json2array($content?->content ?: []);
            $typeExtensions = [
                'word' => 'docx',
                'excel' => 'xlsx',
                'ppt' => 'pptx',
            ];
            if (array_key_exists($file->type, $typeExtensions)) {
                $filePath = empty($content) ? public_path('assets/office/empty.' . $typeExtensions[$file->type]) : public_path($content['url']);
            }
            //
            $relativePath = $file->path . '.' . $file->ext;
            if (file_exists($filePath)) {
                $zip->addFile($filePath, $relativePath);
            } else {
                if (empty($content['url'])) {
                    $zip->addFromString($relativePath, $content['content']);
                } else {
                    $filePath = public_path($content['url']);
                    $zip->addFile($filePath, $relativePath);
                }
            }
        } else {
            if (isset($file->children)) {
                foreach ($file->children as $childFile) {
                    try {
                        self::addFileTreeToZip($zip, (object)$childFile);
                    } catch (\Exception $e) {
                    }
                }
            }
            // 在压缩包中创建文件夹
            $zip->addEmptyDir($file->path);
        }
    }

    /**
     * 根据文件类型判断是否需要安装应用
     * @param $type
     * @return void
     */
    public static function isNeedInstallApp($type): void
    {
        // 文件类型与应用的映射配置
        $fileTypeAppMapping = [
            // Office 应用映射
            [
                'types' => ['word', 'excel', 'ppt', 'docx', 'xlsx', 'pptx'],
                'app_id' => 'office',
                'app_name' => 'OnlyOffice'
            ],
            // Drawio 应用映射
            [
                'types' => ['drawio'],
                'app_id' => 'drawio',
                'app_name' => 'Drawio'
            ],
            // Minder 应用映射
            [
                'types' => ['mind'],
                'app_id' => 'minder',
                'app_name' => 'Minder'
            ]
        ];

        // 遍历配置检查是否需要安装应用
        foreach ($fileTypeAppMapping as $config) {
            if (in_array($type, $config['types'])) {
                Apps::isInstalledThrow($config['app_id']);
            }
        }
    }
}
