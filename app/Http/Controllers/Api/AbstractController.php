<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Http\Controllers\InvokeController;
use Request;

/**
 * Class AbstractController
 * @package App\Http\Controllers\Api
 */
class AbstractController extends InvokeController
{
    /**
     * 写操作只接受 POST
     */
    protected function assertPost(): void
    {
        if (!Request::isMethod('post')) {
            throw new ApiException('参数错误');
        }
    }
}
