/**
 * 代码编辑器（Ace）的语法模式：先按完整文件名（Dockerfile、Makefile、.bashrc 等），再按扩展名，都没有用纯文本
 */

/** 模式名 → 扩展名 / 文件名（^ 开头的是文件名） */
const MODES: Record<string, string> = {
    apache_conf: '^htaccess|^htgroups|^htpasswd|^conf|htaccess|htgroups|htpasswd',
    batchfile: 'bat|cmd',
    c_cpp: 'cpp|c|cc|cxx|h|hh|hpp|ino',
    csharp: 'cs',
    css: 'css',
    dockerfile: '^Dockerfile',
    golang: 'go|golang',
    html: 'html|htm|xhtml|vue|we|wpy',
    java: 'java',
    javascript: 'js|jsm|jsx',
    json: 'json',
    jsp: 'jsp',
    less: 'less',
    lua: 'lua',
    makefile: '^Makefile|^GNUmakefile|^makefile|^OCamlMakefile|make',
    markdown: 'md|markdown',
    mysql: 'mysql',
    nginx: 'nginx|conf',
    ini: 'ini|conf|cfg|prefs',
    objectivec: 'm|mm',
    perl: 'pl|pm',
    perl6: 'p6|pl6|pm6',
    pgsql: 'pgsql',
    php_laravel_blade: 'blade.php',
    php: 'php|inc|phtml|shtml|php3|php4|php5|phps|phpt|aw|ctp|module',
    powershell: 'ps1',
    python: 'py',
    r: 'r',
    ruby: 'rb|ru|gemspec|rake|^Guardfile|^Rakefile|^Gemfile',
    rust: 'rs',
    sass: 'sass',
    scss: 'scss',
    sh: 'sh|bash|^.bashrc',
    sql: 'sql',
    sqlserver: 'sqlserver',
    swift: 'swift',
    typescript: 'ts|typescript|str',
    vbscript: 'vbs|vb',
    verilog: 'v|vh|sv|svh',
    xml: 'xml|rdf|rss|wsdl|xslt|atom|mathml|mml|xul|xbl|xaml|plist',
    yaml: 'yaml|yml',
}

const byName = new Map<string, string>()
const byExt = new Map<string, string>()
for (const [mode, names] of Object.entries(MODES)) {
    for (const name of names.split('|')) {
        const [map, key] = name.startsWith('^') ? [byName, name.slice(1)] : [byExt, name]
        if (!map.has(key)) {
            map.set(key, mode)
        }
    }
}

/** name 为完整文件名（含扩展名） */
export function aceMode(name: string, ext: string): string {
    return byName.get(name) ?? byExt.get(ext.toLowerCase()) ?? 'text'
}
