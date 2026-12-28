<?php

namespace App\Module\Interface;

use App\Exceptions\ApiException;
use App\Module\Base;
use App\Models\User;
use DB;
use FFI;
use FFI\CData;
use FFI\Exception;
use Throwable;

class DooSo
{
    private mixed $so;

    public function __construct($language = null)
    {
        $this->so = FFI::cdef(<<<EOF
                void initialize(char* work, char* token, char* lang);
                char* license();
                char* licenseDecode(char* license);
                char* licenseSave(char* license);
                char* userCreate(char* email, char* password);
                char* translate(char* val, char* val);
                char* md5s(char* text, char* password);
                char* macs();
                char* dooSN();
                char* version();
            EOF, "/usr/lib/doo/doo.so");
        $this->so->initialize("/var/www", null, $language);
        return $this->so;
    }

    /**
     * char转为字符串
     * @param $text
     * @return string
     */
    private static function string($text): string
    {
        if (!($text instanceof CData)) {
            return "";
        }

        try {
            return FFI::string($text);
        } catch (Exception) {
            return "";
        }
    }

    /**
     * License
     * @return array
     */
    public function license(): array
    {
        $array = Base::json2array(self::string($this->so->license()));

        $ips = explode(",", $array['ip']);
        $array['ip'] = [];
        foreach ($ips as $ip) {
            if (Base::is_ipv4($ip)) {
                $array['ip'][] = $ip;
            }
        }

        $domains = explode(",", $array['domain']);
        $array['domain'] = [];
        foreach ($domains as $domain) {
            if (Base::is_domain($domain)) {
                $array['domain'][] = $domain;
            }
        }

        $macs = explode(",", $array['mac']);
        $array['mac'] = [];
        foreach ($macs as $mac) {
            if (Base::isMac($mac)) {
                $array['mac'][] = $mac;
            }
        }

        $emails = explode(",", $array['email']);
        $array['email'] = [];
        foreach ($emails as $email) {
            if (Base::isEmail($email)) {
                $array['email'][] = $email;
            }
        }

        return $array;
    }

    /**
     * 解析License
     * @param $license
     * @return array
     */
    public function licenseDecode($license): array
    {
        return Base::json2array(self::string($this->so->licenseDecode($license)));
    }

    /**
     * 保存License
     * @param $license
     */
    public function licenseSave($license): void
    {
        $res = self::string($this->so->licenseSave($license));
        if ($res != 'success') {
            throw new ApiException($res ?: 'LICENSE 保存失败');
        }
    }

    /**
     * 创建帐号
     * @param $email
     * @param $password
     * @return User|null
     */
    public function userCreate($email, $password): User|null
    {
        $data = Base::json2array(self::string($this->so->userCreate($email, $password)));
        if (Base::isError($data)) {
            throw new ApiException($data['msg'] ?: '注册失败');
        }
        if (DB::transactionLevel() > 0) {
            try {
                DB::commit();
                DB::beginTransaction();
            } catch (Throwable) {
                // do nothing
            }
        }
        $user = User::whereEmail($email)->first();
        if (empty($user)) {
            throw new ApiException('注册失败');
        }
        return $user;
    }

    /**
     * 翻译
     * @param $text
     * @param ?string $lang
     * @return string
     */
    public function translate($text, ?string $lang = ""): string
    {
        if (empty($text)) {
            return "";
        }
        if (empty($lang)) {
            $lang = "";
        }
        return self::string($this->so->translate($text, $lang));
    }

    /**
     * md5防破解
     * @param $text
     * @param string $password
     * @return string
     */
    public function md5s($text, string $password = ""): string
    {
        return self::string($this->so->md5s($text, $password));
    }

    /**
     * 获取php容器mac地址组
     * @return array
     */
    public function macs(): array
    {
        $macs = explode(",", self::string($this->so->macs()));
        $array = [];
        foreach ($macs as $mac) {
            if (Base::isMac($mac)) {
                $array[] = $mac;
            }
        }
        return $array;
    }

    /**
     * 获取当前SN
     * @return string
     */
    public function dooSN(): string
    {
        return self::string($this->so->dooSN());
    }

    /**
     * 获取当前版本
     * @return string
     */
    public function dooVersion(): string
    {
        return self::string($this->so->version());
    }
}
