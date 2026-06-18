# AINote 插件架构图

> 本文档使用 Mermaid 图表展示 AINote 的插件系统架构，可直接在 AINote 中渲染查看。

---

## 一、系统总览

```mermaid
graph TB
    subgraph "用户入口"
        A1[拖放文件] --> APP
        A2[文件选择器] --> APP
        A3[Chrome 浏览 .md URL] --> EXT
    end

    subgraph "Web 应用 (src/)"
        APP[main.js<br/>入口编排器]
        APP --> PARSER[parser.js<br/>markdown-it + 8插件]
        APP --> SETTINGS[settings.js<br/>设置管理器]
        APP --> TOOLBAR[components/toolbar.js]
        APP --> EDITOR[components/editor-mode.js]
        PARSER --> |HTML| APP
        APP --> PIPELINE_WEB[RenderPipeline]
    end

    subgraph "Chrome 扩展 (public/)"
        EXT[content.js<br/>内容脚本编排器]
        EXT --> BG[background.js<br/>Service Worker]
        EXT --> POPUP[popup.js<br/>设置面板]
        EXT --> BRIDGE[bridge.js<br/>隔离世界桥]
        EXT --> |HTML| PIPELINE_EXT[AINotePipeline]
    end

    subgraph "渲染器注册表"
        PIPELINE_WEB --> REGISTRY_WEB[RendererRegistry<br/>(class, singleton)]
        PIPELINE_EXT --> REGISTRY_EXT[AINoteRenderers<br/>(IIFE, global)]
    end

    subgraph "代码块渲染器 (13个)"
        REGISTRY_WEB --> CB[Mermaid, PlantUML, Graphviz<br/>D2, WaveDrom, Nomnoml<br/>Vega, Code/Shiki/hljs]
    end

    subgraph "独立格式渲染器 (5个)"
        REGISTRY_WEB --> SF[IPYNB, CSV, GeoJSON<br/>AsciiDoc, JSON]
    end

    style APP fill:#4CAF50,color:#fff
    style EXT fill:#2196F3,color:#fff
    style REGISTRY_WEB fill:#FF9800,color:#fff
    style REGISTRY_EXT fill:#FF9800,color:#fff
    style PIPELINE_WEB fill:#9C27B0,color:#fff
```

---

## 二、渲染器类型层次

```mermaid
classDiagram
    class RendererRegistry {
        -Array _renderers
        -Array _standaloneRenderers
        +register(meta) void
        +registerStandalone(meta) void
        +getApplicable(container) Array
        +getForFile(pathname) Object
        +getById(id) Object
        +has(id) boolean
        +unregister(id) boolean
        +clear() void
        +getAll() Array
    }

    class CodeBlockRenderer {
        <<interface>>
        +String id
        +String name
        +String[] codeBlockLanguages
        +detect(container) boolean
        +render(container, ctx) Promise
        +String[] dependencies (ext only)
        +String[] cssDependencies (ext only)
    }

    class StandaloneRenderer {
        <<interface>>
        +String id
        +String name
        +String filePattern
        +renderStandalone(rawContent, ctx) Promise
        +String[] dependencies (ext only)
        +String[] cssDependencies (ext only)
    }

    class MermaidRenderer {
        id = "mermaid"
        codeBlockLanguages = ["mermaid"]
        detect() → querySelector code.language-mermaid
        render() → mermaid.render() → replaceWith SVG
    }

    class PlantUMLRenderer {
        id = "plantuml"
        codeBlockLanguages = ["plantuml", "uml"]
        render() → pako deflate → encode64 → fetch SVG
    }

    class CSVStandaloneRenderer {
        id = "csv"
        filePattern = "\\.(csv|tsv)$"
        renderStandalone() → parse → table HTML
    }

    class IPYNBStandaloneRenderer {
        id = "ipynb"
        filePattern = "\\.ipynb$"
        renderStandalone() → JSON.parse → cell by cell
    }

    RendererRegistry "1" --> "0..*" CodeBlockRenderer : _renderers
    RendererRegistry "1" --> "0..*" StandaloneRenderer : _standaloneRenderers
    CodeBlockRenderer <|.. MermaidRenderer : implements
    CodeBlockRenderer <|.. PlantUMLRenderer : implements
    StandaloneRenderer <|.. CSVStandaloneRenderer : implements
    StandaloneRenderer <|.. IPYNBStandaloneRenderer : implements

    class RenderPipeline {
        +run(container, ctx) Promise~Result~
    }

    class RenderResult {
        +String[] success
        +String[] failed
    }

    RenderPipeline --> RendererRegistry : queries
    RenderPipeline --> RenderResult : returns
```

---

## 三、渲染器注册流程

```mermaid
sequenceDiagram
    participant Entry as 入口 (main.js)
    participant Module as 渲染器模块
    participant Registry as RendererRegistry

    Note over Entry: 应用启动
    Entry->>Module: import './renderers/renderer-mermaid.js'

    Note over Module: 模块加载时自动注册
    Module->>Registry: register({ id, name, codeBlockLanguages, detect, render })

    alt 字段缺失
        Registry-->>Module: console.warn + 跳过注册
    else 字段完整
        Registry->>Registry: this._renderers.push(meta)
        Note over Registry: 渲染器已就绪
    end

    Note over Entry: 所有 import 完成，所有渲染器已注册
```

---

## 四、渲染管道执行流程

```mermaid
sequenceDiagram
    participant User as 用户
    participant Entry as main.js / content.js
    participant Parser as markdown-it
    participant Pipeline as RenderPipeline
    participant Registry as RendererRegistry
    participant R1 as Mermaid 渲染器
    participant R2 as PlantUML 渲染器
    participant R3 as Code 渲染器

    User->>Entry: 打开/拖放 .md 文件

    Entry->>Entry: detectFileFormat(fileName)
    Entry->>Registry: getForFile(fileName)

    alt 独立格式 (.ipynb / .csv / .geojson)
        Registry-->>Entry: StandaloneRenderer
        Entry->>StandaloneRenderer: renderStandalone(text, ctx)
        StandaloneRenderer-->>Entry: 全页面 HTML
    else Markdown (.md)
        Entry->>Parser: renderMarkdown(text)
        Parser-->>Entry: HTML (含 language-* 代码块)

        Entry->>Pipeline: run(container, ctx)

        Pipeline->>Registry: getApplicable(container)
        Registry->>Registry: filter(r => r.detect(container))
        Registry-->>Pipeline: [mermaid, plantuml, code, ...]

        loop 顺序执行每个渲染器
            Pipeline->>R1: render(container, ctx)
            alt 成功
                R1-->>Pipeline: Promise.resolve
                Pipeline->>Pipeline: success.push('mermaid')
            else 失败
                R1-->>Pipeline: Promise.reject
                Pipeline->>Pipeline: failed.push('mermaid')
                Note over Pipeline: 不影响后续渲染器
            end
        end

        Pipeline-->>Entry: { success: [...], failed: [...] }
    end

    Entry->>Entry: addCopyButtons() + initDiagramZoom() + addSvgA11y()
    Entry-->>User: 渲染完成
```

---

## 五、双端架构对比

```mermaid
graph LR
    subgraph "Web 应用 (src/)"
        direction TB
        W_ENTRY["main.js<br/>ESM import"]
        W_REG["RendererRegistry<br/>class singleton"]
        W_PIPE["RenderPipeline<br/>class singleton"]
        W_SET["Settings<br/>class + localStorage"]
        W_CODE["Shiki<br/>npm 包"]
    end

    subgraph "共享逻辑"
        S_PATTERN["渲染器接口<br/>detect() + render()"]
        S_PIPELINE["管道模式<br/>顺序执行 + 故障隔离"]
        S_REGISTRY["注册表模式<br/>id + detect + render"]
        S_DETECT["格式匹配<br/>filePattern + getForFile"]
    end

    subgraph "Chrome 扩展 (public/)"
        direction TB
        E_ENTRY["content.js<br/>IIFE"]
        E_REG["AINoteRenderers<br/>IIFE global"]
        E_PIPE["AINotePipeline<br/>IIFE global"]
        E_SET["chrome.storage<br/>sync API"]
        E_CODE["Highlight.js<br/>CDN + 本地缓存"]
    end

    W_ENTRY -.-> S_PATTERN
    W_REG -.-> S_REGISTRY
    W_PIPE -.-> S_PIPELINE
    E_ENTRY -.-> S_PATTERN
    E_REG -.-> S_REGISTRY
    E_PIPE -.-> S_PIPELINE
```

---

## 六、文件处理路由

```mermaid
flowchart TD
    START([文件输入]) --> DETECT{文件扩展名?}

    DETECT -->|".md / .markdown"| MD[Markdown 路径]
    DETECT -->|".ipynb"| IPYNB[IPYNB 渲染器]
    DETECT -->|".csv / .tsv"| CSV[CSV 渲染器]
    DETECT -->|".geojson / .topojson"| GEO[GeoJSON 渲染器]
    DETECT -->|".adoc / .asciidoc"| ADOC[AsciiDoc 渲染器]
    DETECT -->|".json"| JSON[JSON 渲染器]

    MD --> PARSE[markdown-it 解析]
    PARSE --> HTML[生成 HTML<br/>含 language-* 代码块]
    HTML --> PIPELINE[RenderPipeline.run()]

    IPYNB --> SA[renderStandalone()]
    CSV --> SA
    GEO --> SA
    ADOC --> SA
    JSON --> SA

    SA --> RESULT([渲染结果])
    PIPELINE --> POST[后处理<br/>复制按钮 + 缩放 + A11y]
    POST --> RESULT
```

---

## 七、设置系统架构

```mermaid
classDiagram
    class Settings {
        -Object _data
        -Array _listeners
        +get(key) any
        +set(key, value) void
        +update(partial) void
        +reset() void
        +getAll() Object
        +onChange(fn) void
        -_load() void
        -_save() void
        -_notify(change) void
    }

    class SettingsPanel {
        +initSettingsPanel() void
        +toggleSettingsPanel() void
        +render(template) void
    }

    class ThemeManager {
        +UI_THEMES: light, dark, github, ...
        +MD_THEMES: orange, dracula, nord, ...
        +applyTheme(theme) void
        +applyMdTheme(theme) void
        +toggleTheme() void
    }

    class StorageBackend {
        <<interface>>
        +getItem(key) string
        +setItem(key, value) void
    }

    class LocalStorage {
        +getItem(key) string
        +setItem(key, value) void
    }

    class ChromeStorage {
        +sync.get(keys, callback) void
        +sync.set(items) void
    }

    Settings --> StorageBackend : persists to
    StorageBackend <|.. LocalStorage : Web 应用
    StorageBackend <|.. ChromeStorage : Chrome 扩展
    ThemeManager --> Settings : reads/writes
    SettingsPanel --> Settings : reads/writes
    Settings --> "*" : _listeners notify
```

---

## 八、新增渲染器流程图

```mermaid
flowchart LR
    subgraph "Step 1: Web 应用 (src/)"
        S1A["创建 src/js/renderers/<br/>renderer-xxx.js"]
        S1B["import registry<br/>registry.register({...})"]
        S1C["src/js/main.js<br/>添加 import"]
        S1D["src/js/parser.js<br/>DIAGRAM_LANGS 添加语言"]
        S1E["npm install xxx<br/>(如有 npm 依赖)"]
        S1F["npm test + npm run dev<br/>验证"]
        S1A --> S1B --> S1C --> S1D --> S1E --> S1F
    end

    subgraph "Step 2: Chrome 扩展 (public/)"
        S2A["创建 public/renderers/<br/>renderer-xxx.js"]
        S2B["(function(){...})()<br/>AINoteRenderers.register({...})"]
        S2C["public/manifest.json<br/>content_scripts.js[] 添加"]
        S2D["public/content.js<br/>CDN_MAPPINGS 添加"]
        S2E["public/lib/<br/>放入本地库文件"]
        S2F["加载扩展验证"]
        S2A --> S2B --> S2C --> S2D --> S2E --> S2F
    end

    S1F -.-> |"并行开发"| S2A
```

---

## 九、测试架构

```mermaid
graph TB
    subgraph "测试层次"
        direction TB
        UNIT["单元测试 (Vitest)<br/>tests/*.test.js"]
        INT["集成测试 (未来)<br/>端到端渲染验证"]
        E2E["E2E 测试 (未来)<br/>Chrome 扩展 + Web"]
    end

    subgraph "当前覆盖"
        UNIT --> SET["settings.test.js<br/>10 tests"]
        UNIT --> REG["renderer-registry.test.js<br/>15 tests"]
        UNIT --> PIPE["render-pipeline.test.js<br/>4 tests"]
        UNIT --> PARSER["parser.test.js<br/>18 tests"]
    end

    subgraph "运行命令"
        CMD1["npm test<br/>vitest run (单次)"]
        CMD2["npm run test:watch<br/>vitest (监听模式)"]
        CMD3["npm run test:coverage<br/>覆盖率报告"]
    end

    UNIT --> CMD1
    UNIT --> CMD2
    UNIT --> CMD3
```

---

## 核心设计原则

| 原则 | 说明 |
|------|------|
| **策略模式** | 每个渲染器是独立插件，实现 `detect()` + `render()` 或 `renderStandalone()` 接口 |
| **故障隔离** | 单个渲染器失败不影响其他渲染器，Pipeline 用 try-catch 逐个执行 |
| **自注册** | 渲染器模块通过 `import` 副作用自动注册到 Registry，无需手动维护列表 |
| **双端独立** | Web 应用和 Chrome 扩展维护独立代码，共享相同的接口契约和架构模式 |
| **CSP 友好** | Chrome 扩展所有第三方库本地化存储，避免 `unsafe-eval` 违规 |
| **智能检测** | Chrome 扩展自动识别 GitHub/GitLab/Gitea 已渲染页面，避免重复渲染 |
