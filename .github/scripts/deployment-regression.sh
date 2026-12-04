#!/usr/bin/env bash

set -euo pipefail

env_value() {
    local key="$1"
    sed -n "s/^${key}=//p" .env | tail -n 1
}

db_exec() {
    local database username password
    database="$(env_value DB_DATABASE)"
    username="$(env_value DB_USERNAME)"
    password="$(env_value DB_PASSWORD)"

    docker compose exec -T mariadb \
        mariadb --batch --skip-column-names \
        -u"${username}" -p"${password}" "${database}"
}

table_prefix() {
    local prefix
    prefix="$(env_value DB_PREFIX)"
    if [[ ! "$prefix" =~ ^[A-Za-z0-9_]*$ ]]; then
        echo "Invalid database table prefix: ${prefix}" >&2
        exit 1
    fi
    printf '%s' "$prefix"
}

wait_for_services() {
    local deadline service container_id state health all_ready
    local -a services
    mapfile -t services < <(docker compose config --services)
    deadline=$((SECONDS + 300))

    while (( SECONDS < deadline )); do
        all_ready=true
        for service in "${services[@]}"; do
            container_id="$(docker compose ps -q "$service")"
            if [[ -z "$container_id" ]]; then
                all_ready=false
                break
            fi

            state="$(docker inspect --format '{{.State.Status}}' "$container_id")"
            health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container_id")"
            if [[ "$state" != "running" || ( "$health" != "healthy" && "$health" != "none" ) ]]; then
                all_ready=false
                break
            fi
        done

        if [[ "$all_ready" == "true" ]]; then
            return 0
        fi
        sleep 5
    done

    echo "Services did not become healthy within 300 seconds." >&2
    docker compose ps >&2
    return 1
}

check_installation() {
    local port prefix user_count migration_status expected_version setting_response
    wait_for_services

    port="$(env_value APP_PORT)"
    curl --fail --silent --show-error \
        --retry 30 --retry-delay 2 --retry-connrefused \
        "http://127.0.0.1:${port}/health" >/dev/null

    expected_version="$(jq -r '.version' package.json)"
    echo "Checking database-backed API: GET /api/system/setting (expected version: ${expected_version})"
    setting_response="$(curl --fail --silent --show-error \
        --retry 5 --retry-delay 2 --retry-connrefused \
        "http://127.0.0.1:${port}/api/system/setting")"
    jq -e --arg expected_version "$expected_version" '
        .ret == 1
        and .data.reg == "open"
        and .data.server_version == $expected_version
    ' <<<"$setting_response" >/dev/null
    echo "Database-backed API check passed: ret=1, reg=open, server_version=${expected_version}"

    prefix="$(table_prefix)"
    user_count="$(printf 'SELECT COUNT(*) FROM `%susers`;\n' "$prefix" | db_exec | tr -d '[:space:]')"
    if [[ ! "$user_count" =~ ^[1-9][0-9]*$ ]]; then
        echo "Expected seeded users, got: ${user_count:-empty}" >&2
        exit 1
    fi

    migration_status="$(sudo ./cmd artisan migrate:status --no-ansi)"
    printf '%s\n' "$migration_status"
    if grep -qE '[|[:space:]]Pending[|[:space:]]' <<<"$migration_status"; then
        echo "Pending database migrations remain." >&2
        exit 1
    fi
}

seed_upgrade_sentinel() {
    local prefix
    prefix="$(table_prefix)"
    printf "DELETE FROM \`%ssettings\` WHERE name = 'ci_upgrade_sentinel';\n" "$prefix" | db_exec
    printf "INSERT INTO \`%ssettings\` (name, \`desc\`, setting, created_at, updated_at) VALUES ('ci_upgrade_sentinel', 'deployment regression', 'dootask-upgrade-ci', NOW(), NOW());\n" "$prefix" | db_exec

    mkdir -p public/uploads
    printf '%s\n' 'dootask-upgrade-ci' > public/uploads/ci-upgrade-sentinel.txt
}

verify_upgrade_sentinel() {
    local prefix row_count
    prefix="$(table_prefix)"
    row_count="$(printf "SELECT COUNT(*) FROM \`%ssettings\` WHERE name = 'ci_upgrade_sentinel' AND setting = 'dootask-upgrade-ci';\n" "$prefix" | db_exec | tr -d '[:space:]')"
    if [[ "$row_count" != "1" ]]; then
        echo "Database upgrade sentinel was not preserved." >&2
        exit 1
    fi

    grep -qx 'dootask-upgrade-ci' public/uploads/ci-upgrade-sentinel.txt
}

seed_v1_10_migration_sentinel() {
    local prefix
    prefix="$(table_prefix)"
    printf "DELETE FROM \`%ssettings\` WHERE name IN ('microapp_menu', 'aibotSetting');\n" "$prefix" | db_exec
    printf "INSERT INTO \`%ssettings\` (name, \`desc\`, setting, created_at, updated_at) VALUES ('microapp_menu', 'ci legacy microapp', '[{\"id\":\"ci-legacy-app\",\"name\":\"CI Legacy\",\"menu_items\":[{\"label\":\"CI Legacy Menu\",\"url\":\"https://example.com/demo\",\"type\":\"_blank\",\"immersive\":true,\"keep_alive\":true,\"background\":\"#ffffff|#1c1c1e\"}]}]', NOW(), NOW());\n" "$prefix" | db_exec
    printf "INSERT INTO \`%ssettings\` (name, \`desc\`, setting, created_at, updated_at) VALUES ('aibotSetting', 'ci legacy aibot', '{\"openai_key\":\"sk-ci-sentinel\"}', NOW(), NOW());\n" "$prefix" | db_exec
}

verify_v1_10_migration_sentinel() {
    local prefix microapp_json employee_count
    prefix="$(table_prefix)"

    microapp_json="$(printf "SELECT setting FROM \`%ssettings\` WHERE name = 'microapp_menu' LIMIT 1;\n" "$prefix" | db_exec)"
    if [[ -z "$microapp_json" ]]; then
        echo "Migrated microapp_menu setting was not found." >&2
        exit 1
    fi
    jq -e '
        type == "array"
        and length == 1
        and .[0].id == "ci-legacy-app"
        and .[0].menu_items[0].external == true
        and .[0].menu_items[0].chrome == "immersive"
        and .[0].menu_items[0].background.light == "#ffffff"
        and .[0].menu_items[0].background.dark == "#1c1c1e"
        and (.[0].menu_items[0] | has("keep_alive") | not)
        and (.[0].menu_items[0] | has("immersive") | not)
    ' <<<"$microapp_json" >/dev/null

    employee_count="$(printf "SELECT COUNT(*) FROM \`%sai_employees\` e JOIN \`%susers\` u ON u.userid = e.userid WHERE u.email = 'ai-openai@bot.system';\n" "$prefix" "$prefix" | db_exec | tr -d '[:space:]')"
    if [[ "$employee_count" != "1" ]]; then
        echo "Expected legacy ai-openai bot to migrate into ai_employees, got: ${employee_count:-empty}" >&2
        exit 1
    fi
    echo "v1.10 -> v1.11 data migration sentinel verified: microapp_menu converted and ai-openai migrated to ai_employees."
}

verify_forward_upgrade() {
    local branch orig_sha orig_origin tmp_dir port check_json future_sha state_file
    branch="$(git symbolic-ref --short -q HEAD || true)"
    if [[ -z "$branch" ]]; then
        branch="${GITHUB_REF_NAME:-pro}"
        git checkout -B "$branch"
    fi
    orig_sha="$(git rev-parse HEAD)"
    orig_origin="$(git remote get-url origin)"
    port="$(env_value APP_PORT)"
    state_file="docker/logs/update/state.json"

    tmp_dir="$(mktemp -d /tmp/dootask-forward-test-XXXXXX)"
    cleanup_forward_upgrade() {
        sudo git remote set-url origin "$orig_origin" >/dev/null 2>&1 || git remote set-url origin "$orig_origin" >/dev/null 2>&1 || true
        rm -rf "$tmp_dir"
    }
    trap cleanup_forward_upgrade RETURN

    seed_upgrade_sentinel

    # 1. 建立本地模拟远端与临时工作树，完全隔离真实远端
    git init --bare "$tmp_dir/origin.git" >/dev/null 2>&1
    git push "$tmp_dir/origin.git" "HEAD:refs/heads/${branch}" >/dev/null 2>&1
    sudo git config --global --add safe.directory "$tmp_dir/origin.git"
    git remote set-url origin "$tmp_dir/origin.git"
    git config "branch.${branch}.remote" origin

    git clone -b "$branch" "$tmp_dir/origin.git" "$tmp_dir/work" >/dev/null 2>&1
    git -C "$tmp_dir/work" config user.name "DooTask CI"
    git -C "$tmp_dir/work" config user.email "ci@dootask.com"

    # 2. 负向测试：模拟未来版本引用不存在的镜像，验证 pulling_images 阶段零破坏中止
    echo "Forward upgrade test 1/3: verifying image pull failure leaves code and service intact..."
    sed -i -E 's|image: "dootask/appstore:[^"]+"|image: "localhost:1/dootask/nonexistent-ci-image:99.0.0"|' "$tmp_dir/work/docker-compose.yml"
    git -C "$tmp_dir/work" add docker-compose.yml
    git -C "$tmp_dir/work" commit -m "ci: simulate broken future image" >/dev/null 2>&1
    git -C "$tmp_dir/work" push origin "$branch" >/dev/null 2>&1

    if sudo ./cmd update --non-interactive; then
        echo "Expected update to fail when target Docker image cannot be pulled." >&2
        exit 1
    fi
    jq -e '.status == "failed" and .stage == "pulling_images"' "$state_file" >/dev/null
    assert_revision "$orig_sha"
    curl --fail --silent --show-error "http://127.0.0.1:${port}/health" >/dev/null
    echo "Forward upgrade test 1/3 passed: pulling_images aborted cleanly without touching HEAD or running service."

    # 3. 检查更新测试：模拟正常未来版本 99.0.0-ci，验证 --check JSON 输出
    echo "Forward upgrade test 2/3: verifying ./cmd update --check JSON output..."
    git -C "$tmp_dir/work" reset --hard "$orig_sha" >/dev/null 2>&1
    node -e '
        const fs = require("fs");
        const p = process.argv[1];
        const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
        pkg.version = "99.0.0-ci";
        fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
    ' "$tmp_dir/work/package.json"
    git -C "$tmp_dir/work" add package.json
    git -C "$tmp_dir/work" commit -m "release: v99.0.0-ci" >/dev/null 2>&1
    future_sha="$(git -C "$tmp_dir/work" rev-parse HEAD)"
    git -C "$tmp_dir/work" push --force origin "$branch" >/dev/null 2>&1

    check_json="$(sudo ./cmd update --check)"
    echo "update --check output: ${check_json}"
    jq -e --arg branch "$branch" '
        .supported == true
        and .branch == $branch
        and .behind == 1
        and .latest_version == "99.0.0-ci"
        and .has_local_changes == false
    ' <<<"$check_json" >/dev/null
    echo "Forward upgrade test 2/3 passed."

    # 4. 正向测试：使用当前新版 cmd 执行 --non-interactive 升级到 99.0.0-ci
    echo "Forward upgrade test 3/3: running ./cmd update --non-interactive to simulated 99.0.0-ci..."
    sudo ./cmd update --non-interactive
    jq -e '.status == "success" and .stage == "done" and .to_version == "99.0.0-ci"' "$state_file" >/dev/null
    assert_revision "$future_sha"
    check_installation
    verify_upgrade_sentinel
    echo "Forward upgrade test 3/3 passed: current cmd upgraded cleanly to 99.0.0-ci."
}

assert_revision() {
    local expected_sha="$1"
    local actual_sha
    actual_sha="$(git rev-parse HEAD)"
    if [[ "$actual_sha" != "$expected_sha" ]]; then
        echo "Expected revision ${expected_sha}, got ${actual_sha}." >&2
        exit 1
    fi
}

case "${1:-}" in
    check-installation)
        check_installation
        ;;
    seed-upgrade-sentinel)
        seed_upgrade_sentinel
        ;;
    verify-upgrade-sentinel)
        verify_upgrade_sentinel
        ;;
    seed-v1-10-migration-sentinel)
        seed_v1_10_migration_sentinel
        ;;
    verify-v1-10-migration-sentinel)
        verify_v1_10_migration_sentinel
        ;;
    verify-forward-upgrade)
        verify_forward_upgrade
        ;;
    assert-revision)
        assert_revision "${2:?Expected revision is required}"
        ;;
    *)
        echo "Usage: $0 {check-installation|seed-upgrade-sentinel|verify-upgrade-sentinel|seed-v1-10-migration-sentinel|verify-v1-10-migration-sentinel|verify-forward-upgrade|assert-revision <sha>}" >&2
        exit 2
        ;;
esac
