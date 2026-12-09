<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\IndexController;
use App\Http\Controllers\WebDavProtocolController;
use App\Http\Controllers\Api\TestController;
use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\Api\FileAiController;
use App\Http\Controllers\Api\FileDavController;
use App\Http\Controllers\Api\UsersController;
use App\Http\Controllers\Api\PushController;
use App\Http\Controllers\Api\ContactsController;
use App\Http\Controllers\Api\DialogController;
use App\Http\Controllers\Api\PublicController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SystemController;
use App\Http\Controllers\Api\LicenseController;
use App\Http\Controllers\Api\AssistantController;
use App\Http\Controllers\Api\ProjectController;
use App\Http\Controllers\Api\ProjectFieldController;
use App\Http\Controllers\Api\ComplaintController;
use App\Http\Controllers\Api\SearchController;
use App\Http\Controllers\Api\AppsController;
use App\Http\Controllers\Api\AccesstokenController;
use App\Http\Controllers\Api\UploadController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\E2eController;
use App\Http\Controllers\Api\EmployeeController;
use App\Http\Controllers\Api\ProactiveController;
use App\Http\Controllers\Api\MemoryController;
use App\Http\Controllers\Api\ProjectTaskHandoffController;

/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider within a group which
| contains the "web" middleware group. Now create something great!
|
*/


/**
 * 接口
 */
Route::prefix('api')->middleware(['webapi'])->group(function () {
    // 会员
    Route::any('users/{method}',                        UsersController::class);
    Route::any('users/{method}/{action}',               UsersController::class);
    // APP 推送设备
    Route::any('push/{method}',                         PushController::class);
    // 通讯录
    Route::any('contacts/{method}',                     ContactsController::class);
    Route::any('contacts/{method}/{action}',            ContactsController::class);
    // 项目
    Route::any('project/field/{action}',                ProjectFieldController::class)->defaults('method', 'field');
    Route::any('project/{method}',                      ProjectController::class);
    Route::any('project/{method}/{action}',             ProjectController::class);
    Route::any('projecttaskhandoff/{method}',              ProjectTaskHandoffController::class);
    // AI 员工
    Route::any('employee/{method}',                     EmployeeController::class);
    Route::any('employee/{method}/{action}',            EmployeeController::class);
    // AI 关注与记忆
    Route::any('memory/{method}',                       MemoryController::class);
    // AI 主动消息
    Route::any('proactive/{method}',                    ProactiveController::class);
    Route::any('proactive/{method}/{action}',           ProactiveController::class);
    // 仪表盘
    Route::any('dashboard/{method}',                    DashboardController::class);
    Route::any('dashboard/{method}/{action}',           DashboardController::class);
    // 系统
    Route::any('system/{method}',                       SystemController::class);
    Route::any('system/{method}/{action}',              SystemController::class);
    // 在线授权
    Route::any('license/{method}',                      LicenseController::class);
    Route::any('license/{method}/{action}',             LicenseController::class);
    // 对话
    Route::any('dialog/{method}',                       DialogController::class);
    Route::any('dialog/{method}/{action}',              DialogController::class);
    // 文件
    Route::any('file/dav/{action}',                     FileDavController::class)->defaults('method', 'dav');
    Route::any('file/ai/{action}',                      FileAiController::class)->defaults('method', 'ai');
    Route::any('file/{method}',                         FileController::class);
    Route::any('file/{method}/{action}',                FileController::class);
    // 分片上传
    Route::any('upload/{method}',                       UploadController::class);
    Route::any('upload/{method}/{action}',              UploadController::class);
    // 报告
    Route::any('report/{method}',                       ReportController::class);
    Route::any('report/{method}/{action}',              ReportController::class);
    // 公开接口
    Route::any('public/{method}',                       PublicController::class);
    Route::any('public/{method}/{action}',              PublicController::class);
    // 助手
    Route::any('assistant/{method}',                    AssistantController::class);
    Route::any('assistant/{method}/{action}',           AssistantController::class);
    // 投诉
    Route::any('complaint/{method}',                    ComplaintController::class);
    Route::any('complaint/{method}/{action}',           ComplaintController::class);
    // 智能搜索
    Route::any('search/{method}',                       SearchController::class);
    Route::any('search/{method}/{action}',              SearchController::class);
    // 应用相关
    Route::any('apps/{method}',                         AppsController::class);
    Route::any('apps/{method}/{action}',                AppsController::class);

    Route::any('accesstoken/{method}',                  AccesstokenController::class);
    // 传输加密
    Route::any('e2e/{method}',                          E2eController::class);
    // 测试
    Route::any('test/{method}',                         TestController::class);
    Route::any('test/{method}/{action}',                TestController::class);
});

/**
 * WebDAV 协议入口（必须位于页面兜底路由之前）
 * 每个请求走 Basic Auth，不需要 Session/Cookie/CSRF（Finder 列目录逐条目请求，省去每次开 Session）
 */
Route::match([
    'OPTIONS', 'PROPFIND', 'PROPPATCH', 'HEAD', 'GET', 'PUT',
    'MKCOL', 'COPY', 'MOVE', 'DELETE', 'LOCK', 'UNLOCK',
], 'dav/{path?}', WebDavProtocolController::class)->where('path', '.*')->withoutMiddleware([
    \Illuminate\Cookie\Middleware\EncryptCookies::class,
    \Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \Illuminate\View\Middleware\ShareErrorsFromSession::class,
    \Illuminate\Foundation\Http\Middleware\PreventRequestForgery::class,
]);

/**
 * 页面
 */
Route::middleware(['webapi'])->group(function () {
    Route::any('/',                                     IndexController::class);
    Route::any('/{method}',                             IndexController::class);
    Route::any('/{method}/{action}',                    IndexController::class);
    Route::any('/{method}/{action}/{child}',            IndexController::class);
    Route::any('/{method}/{action}/{child}/{n}',        IndexController::class)->where('method', '^(?!(uploads|images)).*');
    Route::any('/{method}/{action}/{child}/{n}/{c}',    IndexController::class)->where('method', '^(?!(uploads|images)).*');
});
