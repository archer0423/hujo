# Cargo — 资产管理结点

## 设计思路

### 定位

Cargo 是 hujo 的资产统一管理层，在 Cocos Creator 的 `assetManager` 之上封装了一层「注册 → 加载 → 缓存 → 引用计数 → 过期释放」的完整生命周期。它把 bundle 内动态资产与远程服务器资产的加载方式统一到同一个 URI 协议下，业务侧只需要 `load` / `alloc` / `free`，不需要感知资产来自 bundle 还是网络。

### 核心抽象

```
Cargo (Knot)                      资产缓存与引用计数，对外统一门面
  ├── CargoRegistry (Knot)        资产注册表：uri → CargoItem（ttl）
  ├── CargoDynamic (Knot)         bundle 动态资产加载器（请求缓存 + 去重）
  └── CargoRemote (Knot)          远程资产加载器（下载 + 手工组装 Asset）

CargoDigest                       缓存条目：asset / ref / recent / ttl
CargoLoadItem                     加载请求：state / promise / abort
```

- **CargoRegistry** — 声明式登记资产：`{ uri, ttl? }`。所有加载前都会先查注册表，未注册的 URI 直接拒绝。`ttl` 在注册时定型：条目缺省取 `options.ttl`，非有限值取 `0`。
- **CargoDynamic** — 解析 `bundle@path#type`，`loadBundle` → 校验存在性 → `bundle.load`（`sprite-frame`/`texture` 自动补 `/spriteFrame`、`/texture` 后缀），成功后写入 Cargo 缓存。请求本身缓存在 `__requests`，同 URI 并发加载自动复用同一个 promise。
- **CargoRemote** — 解析 `remote@path#type.ext`，按类型走不同的拉取管线：基础类型用 `assetManager.loadRemote` / `loadAny`；复合类型（`sprite-atlas` = 贴图 + plist 解析、`bmfont` = 帧图 + fnt 解析、`skeleton` = spine 图集解析）在内存中手工组装出引擎 Asset 再入缓存。
- **CargoDigest / 引用计数** — Cargo 用自维护的 `ref` 计数（与引擎的 addRef/releaseRef 区分开），`recent` 记录最后使用时间；`__lookup`（WeakMap<Asset, uri>）支持从资产反查标识。

### 资产标识（URI）

| 协议 | 格式 | 示例 |
|------|------|------|
| 动态 | `bundle@path#type` | `resources@prefabs/hero#prefab` |
| 远程 | `remote@path#type.ext` | `remote@textures/bg#image.png` |

`type` 为 16 种之一：`image`、`texture`、`sprite-frame`、`sprite-atlas`、`ttfont`、`bmfont`、`buffer`、`text`、`json`、`skeleton`、`audio`、`video`、`particle`、`tiledmap`、`animation`、`prefab`（`util.ts` 的 `CARGO_MAPPINGS` 定义 type → 引擎构造的映射）。`ParseCargoURI` 以第一个 `@`、最后一个 `#`、最后一个 `.` 切分出 `[protocol, path, type, ext]`。

### 资产加载管线

```mermaid
flowchart TD
    A["load(uri)"] --> B{"已注册?\nregistry.has"}
    B -- 否 --> W["warn 并返回"]
    B -- 是 --> C{"已缓存?\ncargo.has"}
    C -- 是 --> OK["直接可用"]
    C -- 否 --> D{"协议?"}
    D -- "bundle@..." --> E["CargoDynamic\n同 URI 请求复用"]
    D -- "remote@..." --> F["CargoRemote\n按 type 走拉取管线"]
    E --> G["loadBundle → 校验 → bundle.load"]
    F --> H["loadRemote / loadAny\n复合类型组装 Asset"]
    G -- 成功 --> S["cargo.set(uri, asset)\nref=0, recent=now"]
    H -- 成功 --> S
    G -- 失败 --> ERR["state=Error\nresolve(false)"]
    H -- 失败 --> ERR
    S --> OK
```

### 引用计数与释放

```mermaid
flowchart LR
    A["alloc(uri, host, key)\nref++ / recent=now\nhost[key]=asset"] --> D
    B["setImage / instantiate\n内部同样走 alloc"] --> D
    D["CargoDigest\nref / recent / ttl"]
    D --> C["free(host, key)\nref-- / host[key]=null"]
    C --> E{"ref==0 ?"}
    E -- "是且到期\nnow-recent>=ttl" --> F["delete(uri)\nabort 在途请求\nassetManager.releaseAsset"]
    E -- 否 --> D
```

`releaseExpires()` 手动扫描全部缓存条目执行上述过期判定；引擎自动调用 `delete` 时只移除条目并中断在途请求，**不**调用 `assetManager.releaseAsset`（只有过期释放路径会真正释放引擎资产）。

### 生命周期

```mermaid
stateDiagram-v2
    [*] --> Registered: ioc.register + link(options)
    Registered --> Attached: attach()\nRemote 设定 _remoteServerAddress
    Attached --> Loading: load / loadBatch / preloadBatch
    Loading --> Cached: set(uri, asset)
    Cached --> Cached: alloc / free（ref 增减）
    Cached --> Cached: releaseExpires（清理过期项）
    Cached --> Detached: delete / detach\nabort 在途请求、清空缓存
    Attached --> Detached: detach()
    Detached --> [*]
```

- CargoRegistry `_attach`：将 `options.ttl` 定型为有限数（默认 0），`_detach` 清空注册表。
- CargoDynamic / CargoRemote `_detach`：对所有在途请求 abort 并清空请求表。
- Cargo `_detach`：逐条 `delete` 并清空 `__items`。

### 关键决策

- **注册前置**：加载必查注册表，资产清单（`CargoItem[]`）成为显式的资产契约，误拼 URI 在加载前就被拦截（`IsValidCargoURI` 还会校验 type 合法性）。
- **请求级去重**：Dynamic/Remote 各自维护 `__requests` 表，并发 `load` 同一 URI 复用同一个 promise；abort 只是打标记（完成回调检查后按 `Aborted` 收尾，不写入缓存）。
- **自维护引用计数**：不依赖引擎 addRef/releaseRef，宿主（Sprite、Node、音源等）通过 `alloc`/`free` 声明持有，配合 `recent + ttl` 实现 LRU 式过期。
- **远程复合资产手工组装**：plist 图集、fnt 位图字体、spine 图集等远程格式由 `parser/` 目录下的解析器归一化后在内存拼装，绕开引擎导入器。
- **preload 仅动态资产**：`Cargo.preloadBatch` 过滤掉 remote 协议后走 `bundle.preload`（写入引擎缓存，后续 load 秒取）；远程资产没有 preload 语义。

### 依赖关系

```mermaid
flowchart TD
    REG["CargoRegistry\n(trait: registry)"] 
    DYN["CargoDynamic\n(trait: dynamic)\ndeps: cargo, registry"]
    REM["CargoRemote\n(trait: remote)\ndeps: cargo, registry"]
    CAR["Cargo\n(trait: cargo)\ndeps: registry, dynamic, remote"]
    CAR --> REG
    CAR --> DYN
    CAR --> REM
    DYN --> CAR
    REM --> CAR
    GUI["Gui / Sound / ListView"] --> CAR
```

依赖在 `ioc.attach` 时按注册顺序挂载（`deps` 数组 resolve 到 `knot[dep]`），因此四个结点必须全部 `ioc.register` 后统一 attach。

## 使用手册

### 注册结点

```ts
import { Cargo, CargoDynamic, CargoRegistry, CargoRemote, ioc } from '@hujo/index';

ioc.register(Cargo, {});
ioc.register(CargoDynamic, {});
ioc.register(CargoRemote, { url: 'http://127.0.0.1:8800/royen/' }); // 资源服务器地址
ioc.register(CargoRegistry, { ttl: 10_000 });                       // 条目缺省 ttl（毫秒）

await ioc.attach(app); // app.cargo / app.registry / app.dynamic / app.remote 挂载完成
```

### 登记资产

```ts
// 单条 / 批量（数组或 Record 均可）
app.registry.register({ uri: 'resources@prefabs/hero#prefab' });      // ttl 缺省 → options.ttl
app.registry.register({ uri: 'ui@en-bold#ttfont', ttl: -1 });         // ttl<0 → 永不过期
app.registry.registerBatch([
  { uri: 'resources@image/character#sprite-atlas', ttl: 30_000 },
  { uri: 'remote@textures/bg#image.png' },
]);

app.registry.has('resources@prefabs/hero#prefab');  // true
app.registry.get('resources@prefabs/hero#prefab');  // CargoItem
```

### 加载与查询

```ts
import { CARGO } from './config/cargo-registry';

// 单个加载（返回是否成功入缓存）
const ok = await app.cargo.load(CARGO.UI_BUTTON.uri);

// 批量加载：parallels 控制并发 worker 数，onprogress 汇报进度
await app.cargo.loadBatch(
  [CARGO.UI_BUTTON.uri, CARGO.UI_ICON.uri],
  4,
  (curr, total) => console.log(`${curr}/${total}`),
);

// 预热（仅动态资产；写入引擎缓存，后续 load 秒取）
await app.cargo.preloadBatch([CARGO.UI_CHARACTER.uri]);

// 查询 / 反查
app.cargo.has(CARGO.UI_BUTTON.uri);          // 是否已缓存
app.cargo.get(CARGO.UI_BUTTON.uri);          // CargoDigest { asset, ref, recent, ttl }
app.cargo.getURI(someAsset);                 // 由 Asset 反查 uri
app.cargo.keys();                            // 全部已缓存 uri

// 加载统计（dynamic / remote 各自暴露）
app.dynamic.stats; // { total, loaded, loading, error, aborted }

// 中断
app.cargo.abort(CARGO.UI_CHARACTER.uri);
app.cargo.abortBatch([...uris]);

// 移除 bundle（releaseAll + removeBundle）
app.cargo.removeBundle('ui');
```

### 引用计数：alloc / free

```ts
// 宿主任意对象；alloc 后 host[key] 即为资产，ref++
const sprite = someSprite;
const frame = app.cargo.alloc<SpriteFrame>(CARGO.UI_ICON.uri, sprite, 'spriteFrame');

// 用完减持；ref 归 0 后才有资格被 releaseExpires 释放
app.cargo.free(sprite, 'spriteFrame');
```

### 便捷 API

```ts
// 图片：图集帧（自动加载图集并增持）或独立 sprite-frame
app.cargo.setImage(sprite, 'btn_ok', CARGO.UI_BUTTON.uri); // 图集帧
app.cargo.setImage(sprite, 'resources@image/logo#sprite-frame'); // 独立帧
app.cargo.unsetImage(sprite);                              // 回收并清空

// 预制体实例化（内部 alloc 到 node['#prefab']，ref 挂在节点上）
const hero = app.cargo.instantiate('resources@prefabs/hero#prefab');
app.cargo.deinstantiate(hero); // 回收时减持
```

### 过期释放

```ts
// 手动触发扫描：释放所有 ref==0 且超过 ttl 的资产
app.cargo.releaseExpires();
```

### 配置项

| 结点 | 选项 | 类型 | 说明 |
|------|------|------|------|
| CargoRegistry | `ttl` | `number?` | 条目缺省存活时间（毫秒）；非有限值定型为 0。条目自带 `ttl` 时优先；负值视为永不过期 |
| CargoRemote | `url` | `string` | 资源服务器地址，attach 时写入 `assetManager.downloader._remoteServerAddress`；路径拼接会去掉两端多余斜杠并 encodeURI |
| Cargo / CargoDynamic | — | — | 无额外选项（继承 `KnotOptions`） |

### 典型场景

**场景一：启动期预载常驻 UI 资产**

```ts
// ttl: -1 的常驻资产，启动时批量预热
await app.cargo.loadBatch(
  Object.values(CARGO).map((i) => i.uri).filter((u) => u.startsWith('ui@')),
  4,
);
```

**场景二：界面打开时按需加载并随界面释放**

```ts
// gui.open 内部即通过 cargo.instantiate 创建视图；视图销毁时 deinstantiate 自动减持
// 业务侧持有额外资产时跟随宿主生命周期 alloc/free：
class ItemIcons {
  private icon: SpriteAtlas | null = null;
  async show() {
    this.icon = app.cargo.alloc<SpriteAtlas>(CARGO.UI_ITEM_ICONS.uri, this, 'icon');
  }
  hide() {
    app.cargo.free(this, 'icon');
  }
}
```

**场景三：后台定期清理过期资产**

```ts
// 配合 Timer：每隔 30s 释放 ref==0 且超时的资产
app.timer.every(30_000, () => app.cargo.releaseExpires());
```

## 注意事项

- **先注册后加载**：`load`/`set` 前必须 `registry.register`，未注册的 URI 只会 warn 并静默失败（`load` 返回 `false`）；URI 的 type 还必须属于 16 种支持类型，否则 `IsValidCargoURI` 拦截。
- **alloc/free 必须成对**：`free` 依赖 `getURI`（WeakMap 反查）找到对应条目减持；只 alloc 不 free 会导致资产永不释放。ref 计数不会自动和引擎的 addRef/releaseRef 同步，不要混用两套释放机制。
- **delete ≠ 释放引擎资产**：`cargo.delete(uri)` 只移除条目并 abort 在途请求，真正的 `assetManager.releaseAsset` 只在 `releaseExpires` 的过期路径（ref==0 且超时）中发生。想立即释放引擎内存要走过期扫描或 `removeBundle`。
- **abort 是协作式的**：中断只打标记，底层 `bundle.load`/`loadRemote` 不会被真正取消，回调仍会到达，只是结果不写入缓存、状态记为 `Aborted`。abort 后立即重新 load 会发起新请求。
- **`setImage` 的两种模式**：传 `atlasName` 时从已缓存图集取帧；不传时把 `frameName` 当作独立 sprite-frame 的 URI。加载失败时两者都会静默不设置，注意排查注册表。
- **preload 只对动态资产生效**：`preloadBatch` 会静默过滤 remote 协议的 URI；远程资产只能靠 `load` 真正拉取。
- **远程复合资产要求配套文件齐全**：`sprite-atlas` 需要同名 `.plist`、`bmfont` 需要同名 `.fnt`、`skeleton` 需要 spine 图集文件，缺一则整组失败；扩展名缺省时 `image`/`texture` 等有默认值（如 `.png`）。
- **远程加载的类型子集**：CargoRemote 仅支持 `image`、`texture`、`sprite-frame`、`sprite-atlas`、`audio`、`video`、`text`、`json`、`buffer`、`bmfont`、`skeleton`；其余类型（`animation`、`particle`、`prefab`、`tiledmap`、`ttfont`）会 warn「暂不支持」并静默返回。
- **CargoRemote attach 会改写全局下载器**：`assetManager.downloader._remoteServerAddress` 是引擎私有字段（源码中以 `@ts-expect-error` 写入），同一进程内只能有一个远程服务器地址。
- **同一 URI 协议决定加载路径**：`ParseCargoURI` 以第一个 `@` 前缀判断协议（`remote` 走远程，其余走 bundle），路径中若含 `@` 需保证协议段在前，否则解析错乱。
- **ttl 语义**：`ttl: 0` 表示 ref 归零后立刻可被释放；负值（如 `-1`）表示永不过期；Registry 选项的非法 `ttl` 会静默归 0，常驻资产务必显式写负值。
