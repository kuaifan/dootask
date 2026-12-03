<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

class CreateUserAccessTokensTable extends Migration
{
    public function up(): void
    {
        Schema::create('user_access_tokens', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->bigInteger('userid')->index()->comment('用户ID');
            $table->string('name', 100)->comment('令牌名称');
            $table->string('token_hash', 64)->unique()->comment('令牌 SHA-256');
            $table->string('token_suffix', 4)->comment('令牌末 4 位，用于辨认');
            $table->timestamp('expires_at')->nullable()->comment('过期时间，空为永久');
            $table->timestamp('last_used_at')->nullable()->comment('最近使用时间');
            $table->string('last_used_ip', 45)->nullable()->comment('最近使用 IP');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_access_tokens');
    }
}
