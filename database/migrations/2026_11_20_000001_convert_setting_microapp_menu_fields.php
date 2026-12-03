<?php

use App\Models\Setting;
use App\Module\Base;
use Illuminate\Database\Migrations\Migration;

/**
 * 管理员自定义菜单（microapp_menu）转成应用窗口新格式（docs/microapp-window/contract.md 第 1.4 节）
 * - 删掉 type、keep_alive、immersive、transparent、disable_scope_css、width、capsule 等旧字段；
 * - `_blank` 一类、external 打开方式转成 `external: true`，immersive 转成 `chrome: immersive`；
 * - 背景色 "浅色|深色" 转成 {light, dark}；没有 key 的自动生成。
 */
class ConvertSettingMicroappMenuFields extends Migration
{
    public function up()
    {
        $row = Setting::whereName('microapp_menu')->first();
        if (!$row) {
            return;
        }
        $data = Base::string2array($row->setting);
        if (empty($data) || !is_array($data)) {
            return;
        }
        $apps = [];
        foreach ($data as $app) {
            if (!is_array($app)) {
                continue;
            }
            $menus = $app['menu_items'] ?? (isset($app['menu']) ? [$app['menu']] : []);
            unset($app['menu']);
            $app['menu_items'] = array_map([$this, 'convertMenu'], is_array($menus) ? $menus : []);
            $apps[] = $app;
        }
        $row->updateInstance(['setting' => Setting::normalizeCustomMicroApps($apps)]);
        $row->save();
    }

    private function convertMenu($menu)
    {
        if (!is_array($menu)) {
            return $menu;
        }
        $type = strtolower(trim((string)($menu['type'] ?? $menu['url_type'] ?? '')));
        $background = $menu['background'] ?? null;
        if (is_string($background) && str_contains($background, '|')) {
            [$light, $dark] = array_map('trim', explode('|', $background, 2));
            $background = array_filter(['light' => $light, 'dark' => $dark]);
        }
        $converted = [
            'key' => $menu['key'] ?? '',
            'location' => $menu['location'] ?? 'application',
            'label' => $menu['label'] ?? '',
            'icon' => $menu['icon'] ?? '',
            'url' => $menu['url'] ?? '',
            'presentation' => 'page',
            'chrome' => !empty($menu['immersive']) ? 'immersive' : 'default',
            'external' => $type === 'external' || str_ends_with($type, '_blank'),
            'background' => $background,
        ];
        if (isset($menu['badge_clear_on_open'])) {
            $converted['badge_clear_on_open'] = (bool)$menu['badge_clear_on_open'];
        }
        if (isset($menu['visible_to'])) {
            $converted['visible_to'] = $menu['visible_to'];
        }
        return $converted;
    }

    public function down()
    {
        // 不回退
    }
}
