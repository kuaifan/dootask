<?php

namespace App\Http\Controllers;

use App\Module\Base;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Foundation\Bus\DispatchesJobs;
use Illuminate\Foundation\Validation\ValidatesRequests;
use Illuminate\Routing\Controller as BaseController;
use Request;

class InvokeController extends BaseController
{
    use AuthorizesRequests, DispatchesJobs, ValidatesRequests;

    /**
     * @param $method
     * @param string $action
     * @return array|void
     */
    public function __invoke($method, $action = '')
    {
        $app = $method ?: 'main';
        if ($action) {
            $app .= "__" . $action;
        }
        // 接口不存在（仅当前控制器自身声明的非魔术 public 方法可作为端点，避免暴露内部或父类方法）
        if (!$this->isRoutableMethod($app)) {
            $msg = "404 not found (" . str_replace("__", "/", $app) . ").";
            return Base::ajaxError($msg);
        }
        //
        $res = $this->__before($method, $action);
        if ($res === true || Base::isSuccess($res)) {
            return $this->$app();
        } else {
            return is_array($res) ? $res : Base::ajaxError($res);
        }
    }

    /**
     * 判断方法是否允许作为路由端点调用
     */
    protected function isRoutableMethod(string $method): bool
    {
        if ($method === '' || str_starts_with($method, '__') || !method_exists($this, $method)) {
            return false;
        }
        $ref = new \ReflectionMethod($this, $method);
        return $ref->isPublic() && $ref->getDeclaringClass()->getName() === static::class;
    }

    /**
     * @param $method
     * @param $action
     * @return bool|array|string
     */
    public function __before($method, $action)
    {
        return true;
    }
}
