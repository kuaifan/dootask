<?php

namespace App\Models;

use App\Exceptions\ApiException;
use App\Module\Base;
use App\Module\Doo;
use App\Module\Timer;
use App\Module\AiEmployee\EmployeeModel;
use Carbon\Carbon;

/**
 * App\Models\Setting
 *
 * @property int $id
 * @property string|null $name
 * @property string|null $desc 参数描述、备注
 * @property array $setting
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelAppend()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel cancelHidden()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel change($array)
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel getKeyValue()
 * @method static \Illuminate\Database\Eloquent\Builder|Setting newModelQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|Setting newQuery()
 * @method static \Illuminate\Database\Eloquent\Builder|Setting query()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel remove()
 * @method static \Illuminate\Database\Eloquent\Builder|AbstractModel saveOrIgnore()
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereCreatedAt($value)
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereDesc($value)
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereId($value)
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereName($value)
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereSetting($value)
 * @method static \Illuminate\Database\Eloquent\Builder|Setting whereUpdatedAt($value)
 * @mixin \Eloquent
 */
class Setting extends AbstractModel
{
    /**
     * 格式化设置参数
     * @param $value
     * @return array
     */
    public function getSettingAttribute($value)
    {
        if (is_array($value)) {
            return $value;
        }
        $value = Base::json2array($value);
        switch ($this->name) {
            // 系统设置
            case 'system':
                $value['system_alias'] = ($value['system_alias'] ?? null) ?: config('app.name');
                $value['image_compress'] = ($value['image_compress'] ?? null) ?: 'open';
                $value['image_quality'] = min(100, max(0, intval($value['image_quality'] ?? 0) ?: 90));
                $value['image_save_local'] = ($value['image_save_local'] ?? null) ?: 'open';
                $value['task_user_limit'] = min(2000, max(1, intval($value['task_user_limit'] ?? 0) ?: 500));
                if (!is_array($value['task_default_time'] ?? null) || count($value['task_default_time']) != 2 || !Timer::isTime($value['task_default_time'][0]) || !Timer::isTime($value['task_default_time'][1])) {
                    $value['task_default_time'] = ['09:00', '18:00'];
                }
                // 项目创建权限：范围（all/departmentOwner/appoint，默认 all）+ 指定人员
                $value['project_add_permission'] = array_values(array_intersect(
                    is_array($value['project_add_permission'] ?? null) ? $value['project_add_permission'] : [],
                    ['all', 'departmentOwner', 'appoint']
                )) ?: ['all'];
                $value['project_add_userids'] = is_array($value['project_add_userids'] ?? null)
                    ? array_values(array_unique(array_filter(array_map('intval', $value['project_add_userids']))))
                    : [];
                break;

            // 文件设置
            case 'fileSetting':
                $value['permission_pack_type'] = ($value['permission_pack_type'] ?? null) ?: 'all';
                $value['permission_pack_userids'] = is_array($value['permission_pack_userids'] ?? null) ? $value['permission_pack_userids'] : [];
                break;

            // AI 机器人设置
            case 'aibotSetting':
                if (!empty($value['claude_token']) && empty($value['claude_key'])) {
                    $value['claude_key'] = $value['claude_token'];
                }
                $array = [];
                $aiList = ['openai', 'claude', 'deepseek', 'gemini', 'grok', 'ollama', 'zhipu', 'qianwen', 'wenxin', 'dooai'];
                $fieldList = ['key', 'secret', 'models', 'model', 'base_url', 'agency', 'temperature', 'system'];
                foreach ($aiList as $aiName) {
                    foreach ($fieldList as $fieldName) {
                        $key = $aiName . '_' . $fieldName;
                        $content = !empty($value[$key]) ? trim($value[$key]) : '';
                        switch ($fieldName) {
                            case 'models':
                                // 新 JSON 数组格式原样保留；仅旧的换行格式按行清洗
                                if ($content && !str_starts_with($content, '[')) {
                                    $content = explode("\n", $content);
                                    $content = array_filter($content);
                                    $content = implode("\n", $content);
                                }
                                $content = is_string($content) ? $content : '';
                                break;
                            case 'model':
                                $models = Setting::AIBotModels2Array($array[$key . 's'], true);
                                $content = in_array($content, $models) ? $content : ($models[0] ?? '');
                                break;
                            case 'temperature':
                                if ($content) {
                                    $content = floatval(min(1, max(0, floatval($content) ?: 0.7)));
                                }
                                break;
                        }
                        $array[$key] = $content;
                    }
                }
                $value = $array;
                break;
        }
        return $value;
    }

    /**
     * 规范任务优先级设置（确保字段完整且仅有一个默认项）
     * @param mixed $list
     * @return array<int, array{name:string,color:string,days:int,priority:int,is_default:int}>
     */
    public static function normalizeTaskPriorityList($list)
    {
        if (!is_array($list)) {
            return [];
        }
        $normalized = [];
        $defaultIndex = null;
        foreach ($list as $item) {
            if (!is_array($item)) {
                continue;
            }
            $name = trim((string)($item['name'] ?? ''));
            $color = trim((string)($item['color'] ?? ''));
            $priority = intval($item['priority'] ?? 0);
            if ($name === '' || $color === '' || $priority <= 0) {
                continue;
            }
            $days = intval($item['days'] ?? 0);
            $isDefault = !empty($item['is_default']) || !empty($item['default']);
            if ($defaultIndex === null && $isDefault) {
                $defaultIndex = count($normalized);
            }
            $normalized[] = [
                'name' => $name,
                'color' => $color,
                'days' => $days,
                'priority' => $priority,
                'is_default' => $isDefault ? 1 : 0,
            ];
        }
        if (!empty($normalized)) {
            $defaultIndex = $defaultIndex ?? 0;
            foreach ($normalized as $i => $row) {
                $normalized[$i]['is_default'] = $i === $defaultIndex ? 1 : 0;
            }
        }
        return array_values($normalized);
    }

    /**
     * 获取默认任务优先级（来自 settings.priority）
     * @param array|null $list
     * @return array|null
     */
    public static function getDefaultTaskPriorityItem($list = null)
    {
        $list = $list ?? Base::setting('priority');
        $list = self::normalizeTaskPriorityList($list);
        if (empty($list)) {
            return null;
        }
        foreach ($list as $item) {
            if (!empty($item['is_default'])) {
                return $item;
            }
        }
        return $list[0];
    }

    /**
     * 是否开启 AI 助手
     * @return bool
     */
    public static function AIOpen()
    {
        $setting = Base::setting('aibotSetting');
        if (!is_array($setting) || empty($setting)) {
            return false;
        }
        foreach (array_keys(EmployeeModel::SOURCE_NAMES) as $vendor) {
            if (self::isAIBotVendorEnabled($setting, $vendor)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 判断 AI 机器人厂商是否启用
     * @param array $setting
     * @param string $vendor
     * @return bool
     */
    public static function isAIBotVendorEnabled(array $setting, string $vendor): bool
    {
        $key = trim((string)($setting[$vendor . '_key'] ?? ''));
        return match ($vendor) {
            'ollama' => $key !== '' || !empty($setting['ollama_base_url']),
            default => $key !== '',
        };
    }

    /**
     * AI 机器人模型转数组
     * @param $models
     * @param bool $retValue 仅返回模型 value 列表
     * @param bool $visibleOnly 仅返回可见模型（跳过标记 hidden 的项，供展示给终端用户的场景）
     * @return array
     */
    public static function AIBotModels2Array($models, $retValue = false, $visibleOnly = false)
    {
        $list = null;
        if (is_array($models)) {
            $list = $models;
        } else {
            $text = trim((string)$models);
            if ($text !== '' && str_starts_with($text, '[')) {
                $decoded = json_decode($text, true);
                if (is_array($decoded)) {
                    $list = $decoded;
                }
            }
            if ($list === null) {
                $list = explode("\n", (string)$models);
            }
        }
        $array = [];
        foreach ($list as $item) {
            if (is_array($item)) {
                // 新 JSON 记录格式：{id,name,thinking}（兼容 {value,label}）
                $value = trim((string)($item['id'] ?? $item['value'] ?? ''));
                if ($value === '') {
                    continue;
                }
                // 隐藏模型：仍保存在设置中，但展示给终端用户时跳过（$visibleOnly）
                if ($visibleOnly && !empty($item['hidden'])) {
                    continue;
                }
                $label = trim((string)($item['name'] ?? $item['label'] ?? ''));
                $thinking = strtolower(trim((string)($item['thinking'] ?? 'off')));
                if (!in_array($thinking, ['off', 'low', 'medium', 'high'], true)) {
                    $thinking = 'off';
                }
                $array[] = [
                    'value' => $value,
                    'label' => $label !== '' ? $label : $value,
                    'thinking' => $thinking,
                ];
            } else {
                // 兼容旧字符串格式 "id|name"
                $arr = Base::newTrim(explode('|', $item . '|'));
                if ($arr[0]) {
                    $array[] = [
                        'value' => $arr[0],
                        'label' => $arr[1] ?: $arr[0],
                        'thinking' => 'off',
                    ];
                }
            }
        }
        if ($retValue) {
            return array_column($array, 'value');
        }
        return $array;
    }

    /**
     * 获取指定模型的思考档位（off|low|medium|high），未配置返回 off
     * @param string|array $models 模型列表设置（JSON 字符串或旧格式）
     * @param string $modelName 模型 ID
     * @return string
     */
    public static function AIBotModelThinking($models, $modelName)
    {
        $modelName = trim((string)$modelName);
        if ($modelName === '') {
            return 'off';
        }
        foreach (self::AIBotModels2Array($models) as $item) {
            if ($item['value'] === $modelName) {
                return $item['thinking'] ?? 'off';
            }
        }
        return 'off';
    }

    /**
     * 规范自定义微应用配置
     * @param array $list
     * @return array
     */
    public static function normalizeCustomMicroApps($list)
    {
        if (!is_array($list)) {
            return [];
        }
        $apps = [];
        foreach ($list as $item) {
            $app = self::normalizeCustomMicroAppItem($item);
            if ($app) {
                $apps[] = $app;
            }
        }
        return $apps;
    }

    /**
     * 根据用户身份过滤可见的自定义微应用
     * @param array $apps
     * @param \App\Models\User|null $user
     * @return array
     */
    public static function filterCustomMicroAppsForUser(array $apps, $user)
    {
        if (empty($apps)) {
            return [];
        }
        $isAdmin = $user ? $user->isAdmin() : false;
        $userId = $user ? intval($user->userid) : 0;
        $filtered = [];
        foreach ($apps as $app) {
            $visible = self::normalizeCustomMicroVisible($app['visible_to'] ?? ['admin']);
            if (!self::isCustomMicroVisibleTo($visible, $isAdmin, $userId)) {
                continue;
            }
            if (empty($app['menu_items']) || !is_array($app['menu_items'])) {
                continue;
            }
            $menus = array_values(array_filter($app['menu_items'], function ($menu) use ($isAdmin, $userId) {
                if (!isset($menu['visible_to'])) {
                    return true;
                }
                $visible = self::normalizeCustomMicroVisible($menu['visible_to']);
                return self::isCustomMicroVisibleTo($visible, $isAdmin, $userId);
            }));
            if (empty($menus)) {
                continue;
            }
            $app['menu_items'] = $menus;
            $filtered[] = $app;
        }
        return $filtered;
    }

    /**
     * 将存储结构转换成 appstore 接口同款格式
     * @param array $apps
     * @param bool $keepVisible 是否保留可见范围（仅管理员编辑场景需要，用于回填）
     * @return array
     */
    public static function formatCustomMicroAppsForResponse(array $apps, bool $keepVisible = false)
    {
        return array_values(array_map(function ($app) use ($keepVisible) {
            if ($keepVisible) {
                $app['visible_to'] = self::normalizeCustomMicroVisible($app['visible_to'] ?? ['admin']);
            } else {
                unset($app['visible_to']);
                if (!empty($app['menu_items']) && is_array($app['menu_items'])) {
                    $app['menu_items'] = array_values(array_map(function ($menu) {
                        unset($menu['visible_to']);
                        return $menu;
                    }, $app['menu_items']));
                }
            }
            return $app;
        }, $apps));
    }

    /**
     * 规范自定义微应用
     * @param array $item
     * @return array|null
     */
    protected static function normalizeCustomMicroAppItem($item)
    {
        if (!is_array($item)) {
            return null;
        }
        $id = trim($item['id'] ?? '');
        if ($id === '') {
            return null;
        }
        $name = Base::newTrim($item['name'] ?? '');
        $version = Base::newTrim($item['version'] ?? '') ?: 'custom';
        $normalizedMenus = [];
        foreach ((array)($item['menu_items'] ?? []) as $menu) {
            $formattedMenu = self::normalizeCustomMicroMenuItem($menu, $name ?: $id, array_column($normalizedMenus, 'key'));
            if ($formattedMenu) {
                $normalizedMenus[] = $formattedMenu;
            }
        }
        if (empty($normalizedMenus)) {
            return null;
        }
        // 不对整体 newTrim：会把布尔值转成字符串
        return [
            'id' => $id,
            'name' => $name,
            'version' => $version,
            'menu_items' => $normalizedMenus,
            'visible_to' => self::normalizeCustomMicroVisible($item['visible_to'] ?? 'admin'),
        ];
    }

    /**
     * 规范自定义微应用菜单项（字段同应用的 menu_items，见 docs/microapp-window/contract.md 第 1.2、1.4 节）
     * @param array $menu
     * @param string $fallbackLabel
     * @param array $usedKeys 同一应用里已用掉的 key
     * @return array|null
     */
    protected static function normalizeCustomMicroMenuItem($menu, $fallbackLabel = '', array $usedKeys = [])
    {
        if (!is_array($menu)) {
            return null;
        }
        $url = trim($menu['url'] ?? '');
        if ($url === '') {
            return null;
        }
        $key = trim((string)($menu['key'] ?? ''));
        if ($key === '' || in_array($key, $usedKeys, true)) {
            $index = count($usedKeys) + 1;
            do {
                $key = 'menu' . $index++;
            } while (in_array($key, $usedKeys, true));
        }
        $location = trim($menu['location'] ?? '');
        if (!in_array($location, ['application', 'application/admin', 'main/menu'], true)) {
            $location = 'application';
        }
        $presentation = trim($menu['presentation'] ?? '');
        if (!in_array($presentation, ['page', 'window'], true)) {
            $presentation = 'page';
        }
        $payload = [
            'key' => $key,
            'location' => $location,
            'label' => trim($menu['label'] ?? '') ?: $fallbackLabel,
            'icon' => Base::newTrim($menu['icon'] ?? ''),
            'url' => $url,
            'presentation' => $presentation,
            'chrome' => ($menu['chrome'] ?? '') === 'immersive' ? 'immersive' : 'default',
            'popout' => !isset($menu['popout']) || (bool)$menu['popout'],
            'external' => (bool)($menu['external'] ?? false),
            'badge_clear_on_open' => !isset($menu['badge_clear_on_open']) || (bool)$menu['badge_clear_on_open'],
        ];
        if ($presentation === 'window') {
            $payload['window'] = self::normalizeCustomMicroWindow($menu['window'] ?? null);
        }
        $background = $menu['background'] ?? null;
        if (is_string($background) && trim($background) !== '') {
            $payload['background'] = trim($background);
        } elseif (is_array($background)) {
            $colors = array_filter([
                'light' => trim((string)($background['light'] ?? '')),
                'dark' => trim((string)($background['dark'] ?? '')),
            ]);
            if ($colors) {
                $payload['background'] = $colors;
            }
        }
        if (isset($menu['visible_to'])) {
            $payload['visible_to'] = self::normalizeCustomMicroVisible($menu['visible_to']);
        }
        return $payload;
    }

    /**
     * 规范自定义菜单的窗口参数（presentation 为 window 时，默认值见 contract 第 1.2 节）
     * @param mixed $window
     * @return array
     */
    protected static function normalizeCustomMicroWindow($window)
    {
        $window = is_array($window) ? $window : [];
        $size = function ($key, $default) use ($window) {
            $value = intval($window[$key] ?? 0);
            return $value > 0 ? min($value, 4000) : $default;
        };
        $flag = function ($key, $default) use ($window) {
            return isset($window[$key]) ? (bool)$window[$key] : $default;
        };
        $mask = $flag('mask', false);
        return [
            'width' => $size('width', 420),
            'height' => $size('height', 640),
            'mask' => $mask,
            'mask_closable' => $mask && $flag('mask_closable', false),
            'draggable' => $flag('draggable', true),
            'resizable' => $flag('resizable', true),
        ];
    }

    /**
     * 规范自定义微应用可见范围
     * @param mixed $value
     * @return array
     */
    public static function normalizeCustomMicroVisible($value)
    {
        if (is_array($value)) {
            $list = array_filter(array_map('trim', $value));
        } else {
            $list = array_filter(array_map('trim', explode(',', (string)$value)));
        }
        if (empty($list)) {
            return ['admin'];
        }
        if (in_array('all', $list)) {
            return ['all'];
        }
        return array_values($list);
    }

    /**
     * 判断自定义微应用是否可见
     * @param array $visible
     * @param bool $isAdmin
     * @param int $userId
     * @return bool
     */
    public static function isCustomMicroVisibleTo(array $visible, bool $isAdmin, int $userId)
    {
        if (in_array('all', $visible)) {
            return true;
        }
        if ($isAdmin && in_array('admin', $visible)) {
            return true;
        }
        if ($userId > 0 && in_array((string)$userId, $visible, true)) {
            return true;
        }
        return false;
    }

    /**
     * 验证邮箱地址（过滤忽略地址）
     * @param $array
     * @param \Closure $resultClosure
     * @param \Closure|null $emptyClosure
     * @return array|mixed
     */
    public static function validateAddr($array, $resultClosure, $emptyClosure = null)
    {
        if (!is_array($array)) {
            $array = [$array];
        }
        $ignoreAddr = Base::settingFind('emailSetting', 'ignore_addr');
        $ignoreAddr = explode("\n", $ignoreAddr);
        $ignoreArray = ['admin@dootask.com', 'test@dootask.com'];
        foreach ($ignoreAddr as $item) {
            if (Base::isEmail($item)) {
                $ignoreArray[] = trim($item);
            }
        }
        if ($ignoreArray) {
            $array = array_diff($array, $ignoreArray);
        }
        if ($array) {
            if ($resultClosure instanceof \Closure) {
                foreach ($array as $value) {
                    $resultClosure($value);
                }
            }
        } else {
            if ($emptyClosure instanceof \Closure) {
                $emptyClosure();
            }
        }
        return $array;
    }

    /**
     * 验证消息限制
     * @param $type
     * @param $msg
     * @return void
     */
    public static function validateMsgLimit($type, $msg)
    {
        $keyName = 'msg_edit_limit';
        $error = '此消息不可修改';
        if ($type == 'rev') {
            $keyName = 'msg_rev_limit';
            $error = '此消息不可撤回';
        }
        $limitNum = intval(Base::settingFind('system', $keyName, 0));
        if ($limitNum <= 0) {
            return;
        }
        if ($msg instanceof WebSocketDialogMsg) {
            $dialogMsg = $msg;
        } else {
            $dialogMsg = WebSocketDialogMsg::find($msg);
        }
        if (!$dialogMsg) {
            return;
        }
        $limitTime = Carbon::parse($dialogMsg->created_at)->addMinutes($limitNum);
        if ($limitTime->lt(Carbon::now())) {
            throw new ApiException('已超过' . Base::forumMinuteDay($limitNum) . '，' . $error);
        }
    }
}
