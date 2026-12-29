import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type {} from "../../core/noname/util/platform-content";

interface Pack {
	id: string;
	name: string;
	category: string;
	kind: string;
	key: string;
	bundled: boolean;
	requires: string[];
	size: number;
	downloadSize?: number;
	status: string;
	received: number;
	error: string;
	active: boolean;
	installed: boolean;
}

interface PackState {
	enabled: boolean;
	source: string;
	release: string;
	revision: string;
	restartRequired: boolean;
	packs: Pack[];
}

interface PackBridge {
	activate(): Promise<PackState>;
	getState(): Promise<PackState>;
	setSource(options: { url: string }): Promise<PackState>;
	download(options: { ids: string[] }): Promise<PackState>;
	pause(options: { id: string }): Promise<PackState>;
	remove(options: { id: string }): Promise<PackState>;
	importFile(options: { id: string }): Promise<PackState>;
	addListener(event: "state", listener: (state: PackState) => void): Promise<PluginListenerHandle>;
}

/** Host-only resource UI; upstream modes and skills keep using their original asset paths. */
export async function initializeContentPacks(lib: any, game: any, ui: any) {
	const bridge = registerPlugin<PackBridge>("ContentPacks");
	let state = await bridge.activate();
	if (!state.enabled) return;
	const active = state.packs.filter(pack => pack.active);
	const installedCharacters = new Set(active.filter(pack => pack.kind === "character").map(pack => pack.key));
	const installedModes = new Set(active.filter(pack => pack.kind === "mode").map(pack => pack.key));
	const activeExtensions = new Set(active.filter(pack => pack.kind === "extension").map(pack => pack.key));
	const known = new Set<string>(readList("noname_content_characters"));
	const knownExtensions = new Set<string>(readList("noname_content_extensions"));
	const managedExtensions = new Set(state.packs.filter(pack => pack.kind === "extension").map(pack => pack.key));
	window.nonamePlatformContent = {
		async configure(config) {
			config.characters = config.characters.filter((key: string) => installedCharacters.has(key) || !state.packs.some(pack => pack.kind === "character" && pack.key === key));
			for (const key of installedCharacters) if (!known.has(key) && !config.characters.includes(key)) config.characters.push(key);
			config.extensions = config.extensions.filter((key: string) => !managedExtensions.has(key) || activeExtensions.has(key));
			for (const key of activeExtensions) {
				if (!config.extensions.includes(key)) config.extensions.push(key);
				if (!knownExtensions.has(key)) await game.promises.saveConfig(`extension_${key}_enable`, true);
			}
			await game.promises.saveConfig("characters", config.characters);
			await game.promises.saveConfig("extensions", config.extensions);
			localStorage.setItem("noname_content_characters", JSON.stringify([...installedCharacters]));
			localStorage.setItem("noname_content_extensions", JSON.stringify([...activeExtensions]));
		},
	};
	lib.onprepare.push(() => {
		// Import all skill definitions for cross-pack references; limit playable characters to installed packs.
		lib.config.all.mode = lib.config.all.mode.filter((key: string) => installedModes.has(key) || lib.mode[key]?.fromextension);
		if (!lib.config.all.mode.includes(lib.config.mode)) {
			lib.config.mode = "identity";
			sessionStorage.setItem("noname_return_to_mode_select", "true");
		}
	});
	lib.onload.push(() => {
		lib.config.all.characters = lib.config.all.characters.filter((key: string) => installedCharacters.has(key) || !state.packs.some(pack => pack.kind === "character" && pack.key === key));
	});

	const host = document.createElement("div");
	host.id = "noname-content-packs";
	// The game scales body for its arena. Keep the platform dialog in viewport coordinates.
	document.documentElement.append(host);
	const root = host.attachShadow({ mode: "open" });
	const style = node("style");
	style.textContent = styles;
	root.append(style);
	const launcher = node("button", "资源中心", "launcher");
	launcher.type = "button";
	root.append(launcher);
	let overlay: HTMLDivElement | undefined;
	let list: HTMLDivElement | undefined;
	let count: HTMLSpanElement | undefined;
	let downloadButton: HTMLButtonElement | undefined;
	let statusText: HTMLParagraphElement | undefined;
	let restartButton: HTMLButtonElement | undefined;
	let category = "mode";
	let search = "";
	let message = "";
	let busy = false;
	let previousFocus: Element | null = null;
	const selected = new Set<string>();
	const labels: Record<string, string> = { mode: "模式", character: "武将包", voice: "语音包", music: "音乐", appearance: "外观", extension: "扩展", installed: "已下载", tasks: "下载任务" };
	const phases: Record<string, string> = { installed: "已启用", restart: "重启后启用", removed: "重启后移除", available: "未下载", queued: "等待下载", running: "下载中", paused: "已暂停", verifying: "校验中", installing: "安装中", failed: "下载失败" };
	const working = (pack: Pack) => ["queued", "running", "verifying", "installing"].includes(pack.status);
	const format = (bytes: number) => (bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
	const plan = () => {
		const ids = new Set<string>();
		const include = (id: string) => {
			const pack = state.packs.find(item => item.id === id);
			if (!pack || pack.installed || ids.has(id)) return;
			ids.add(id);
			pack.requires.forEach(include);
		};
		selected.forEach(include);
		return state.packs.filter(pack => ids.has(pack.id));
	};
	const summary = () => {
		const packs = plan();
		if (count) count.textContent = packs.length ? `已选 ${packs.length} 包 · 需下载 ${format(packs.reduce((sum, pack) => sum + Math.max(0, (pack.downloadSize || 0) - pack.received), 0))}（含所需依赖）` : "勾选需要的内容，保留原图与原音";
		if (downloadButton) downloadButton.disabled = busy || packs.length === 0;
		if (statusText) {
			statusText.textContent = message || (state.restartRequired ? "资源变更已准备完成。结束当前对局后，重启游戏即可应用。" : "当前对局使用的内容保持到本局结束。下载成功后重启应用。 ");
			statusText.classList.toggle("notice", !!message || state.restartRequired);
		}
		launcher.textContent = state.packs.some(working) ? "资源下载中…" : state.restartRequired ? "资源中心 · 待重启" : "资源中心";
		if (restartButton) restartButton.hidden = !state.restartRequired;
	};
	const close = () => {
		overlay?.remove();
		overlay = undefined;
		list = undefined;
		if (previousFocus instanceof HTMLElement) previousFocus.focus();
	};
	const run = async (action: () => Promise<PackState>) => {
		try {
			state = await action();
			message = "";
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		renderList();
		summary();
	};
	const renderList = () => {
		if (!list) return;
		const scroll = list.scrollTop;
		list.replaceChildren();
		const packs = state.packs.filter(pack => {
			const matches = category === "installed" ? pack.installed || pack.active : category === "tasks" ? working(pack) || ["paused", "failed", "restart"].includes(pack.status) : pack.category === category;
			return matches && (!search || pack.name.toLowerCase().includes(search.toLowerCase()));
		});
		for (const pack of packs) {
			const row = node("article", undefined, "pack");
			row.dataset.id = pack.id;
			const checkbox = node("input");
			checkbox.type = "checkbox";
			checkbox.checked = selected.has(pack.id);
			checkbox.setAttribute("aria-label", `选择${pack.name}`);
			checkbox.disabled = pack.installed || working(pack);
			checkbox.onchange = () => {
				if (checkbox.checked) selected.add(pack.id);
				else selected.delete(pack.id);
				summary();
			};
			const detail = node("div", undefined, "detail");
			detail.append(node("h3", pack.name));
			const description = pack.bundled ? "基础内容 · 已包含" : `${pack.downloadSize ? format(pack.downloadSize) : "规则已内置"} · ${phases[pack.status] || pack.status}`;
			detail.append(node("p", description, "muted"));
			if (pack.requires.length) detail.append(node("p", `依赖：${pack.requires.map(id => state.packs.find(item => item.id === id)?.name || id).join("、")}`, "dependencies"));
			if (pack.error) detail.append(node("p", pack.error, "error"));
			if (["running", "paused", "verifying", "installing"].includes(pack.status)) {
				const progress = node("progress");
				progress.max = pack.downloadSize || 1;
				progress.value = pack.received;
				progress.setAttribute("aria-label", `${pack.name}下载进度`);
				detail.append(progress, node("small", `${format(pack.received)} / ${format(pack.downloadSize || 0)}`));
			}
			const actions = node("div", undefined, "pack-actions");
			if (!pack.bundled) {
				if (["queued", "running"].includes(pack.status)) actions.append(button("暂停", () => run(() => bridge.pause({ id: pack.id }))));
				else if (!pack.installed && !working(pack)) {
					actions.append(
						button(pack.status === "paused" ? "续传" : pack.status === "failed" ? "重选" : "选择", () => {
							selected.add(pack.id);
							renderList();
							summary();
						})
					);
					if ((pack.downloadSize || 0) > 0) actions.append(button("导入", () => run(() => bridge.importFile({ id: pack.id }))));
				} else if (pack.installed)
					actions.append(
						button("移除", () => {
							if (confirm(`移除“${pack.name}”？当前对局可继续，重启后释放资源，不删除存档。`)) void run(() => bridge.remove({ id: pack.id }));
						})
					);
			}
			row.append(checkbox, detail, actions);
			list.append(row);
		}
		if (!packs.length) list.append(node("p", category === "tasks" ? "暂无下载任务" : "没有匹配的资源包", "empty"));
		list.scrollTop = scroll;
	};
	const open = async () => {
		if (overlay) return;
		state = await bridge.getState();
		previousFocus = document.activeElement;
		overlay = node("div", undefined, "overlay");
		const panel = node("section", undefined, "panel");
		panel.setAttribute("role", "dialog");
		panel.setAttribute("aria-modal", "true");
		panel.setAttribute("aria-label", "资源中心");
		panel.tabIndex = -1;
		const header = node("header");
		header.append(node("span", "无名杀 · 内容工坊", "eyebrow"), node("h2", "资源中心"), node("p", "按你的玩法，选择你的内容", "subtitle"));
		const done = button("关闭", close, "close");
		done.setAttribute("aria-label", "关闭资源中心");
		header.append(done);
		panel.append(header);
		const tabs = node("nav", undefined, "tabs");
		tabs.setAttribute("aria-label", "资源分类");
		for (const [key, label] of Object.entries(labels)) {
			const tab = button(label, () => {
				category = key;
				for (const item of tabs.querySelectorAll("button")) item.setAttribute("aria-pressed", String(item === tab));
				renderList();
			});
			tab.setAttribute("aria-pressed", String(category === key));
			tabs.append(tab);
		}
		panel.append(tabs);
		const searchBox = node("input", undefined, "search");
		searchBox.type = "search";
		searchBox.placeholder = "搜索模式、武将包或扩展";
		searchBox.setAttribute("aria-label", "搜索资源包");
		searchBox.value = search;
		searchBox.oninput = () => {
			search = searchBox.value;
			renderList();
		};
		panel.append(searchBox);
		list = node("div", undefined, "list");
		panel.append(list);
		statusText = node("p", undefined, "status");
		statusText.setAttribute("aria-live", "polite");
		panel.append(statusText);
		const footer = node("footer");
		count = node("span", undefined, "selection");
		downloadButton = button(
			"下载所选内容",
			async () => {
				const packs = plan();
				if (!packs.length) return;
				busy = true;
				summary();
				await run(() => bridge.download({ ids: packs.map(pack => pack.id) }));
				selected.clear();
				busy = false;
				category = "tasks";
				close();
				await open();
			},
			"primary"
		);
		footer.append(count, downloadButton);
		panel.append(footer);
		const options = node("details", undefined, "options");
		options.append(node("summary", "下载源与离线导入"));
		const source = node("input");
		source.type = "url";
		source.value = state.source;
		source.placeholder = "https://你的资源下载站/对应版本/";
		source.setAttribute("aria-label", "资源下载源");
		const save = button("保存地址", () => run(() => bridge.setSource({ url: source.value })));
		const sourceRow = node("div", undefined, "source-row");
		sourceRow.append(source, save);
		options.append(sourceRow, node("p", state.source ? "可配置自己的下载站。也可使用各资源卡片的“导入”，安装电脑传来的对应 ZIP 文件。" : "当前未配置在线下载站。可先使用各资源卡片的“导入”，安装电脑传来的对应 ZIP 文件。", "muted"));
		panel.append(options);
		restartButton = button(
			"保存对局后重启应用",
			() => {
				if (confirm("请确认当前进度已保存。现在重新加载游戏并应用已下载内容？")) {
					sessionStorage.setItem("noname_return_to_mode_select", "true");
					game.reload();
				}
			},
			"restart"
		);
		panel.append(restartButton);
		overlay.append(panel);
		root.append(overlay);
		panel.focus();
		overlay.addEventListener("keydown", event => {
			if (event.key === "Escape") {
				event.stopPropagation();
				close();
				return;
			}
			if (event.key !== "Tab") return;
			const focusable = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),summary")).filter(item => item.getClientRects().length);
			const first = focusable[0],
				last = focusable.at(-1);
			if (event.shiftKey && (root.activeElement === first || root.activeElement === panel)) {
				event.preventDefault();
				last?.focus();
			} else if (!event.shiftKey && root.activeElement === last) {
				event.preventDefault();
				first?.focus();
			}
		});
		for (const event of ["pointerdown", "pointerup", "touchstart", "touchend", "click"]) overlay.addEventListener(event, event => event.stopPropagation());
		renderList();
		summary();
	};
	launcher.onclick = () => {
		void open();
	};
	await bridge.addListener("state", incoming => {
		state = incoming;
		renderList();
		summary();
	});
	// The regular game menu owns the entry after the arena exists; keep the splash entry compact.
	lib.arenaReady.push(() => {
		ui.create.system(
			"资源",
			() => {
				void open();
			},
			true
		);
		launcher.hidden = true;
	});
	summary();
}

function readList(key: string): string[] {
	try {
		const value = JSON.parse(localStorage.getItem(key) || "[]");
		return Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
	} catch {
		return [];
	}
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag);
	if (text) element.textContent = text;
	if (className) element.className = className;
	return element;
}

function button(text: string, action: () => unknown, className?: string) {
	const element = node("button", text, className);
	element.type = "button";
	element.onclick = () => {
		void action();
	};
	return element;
}

const styles = `
:host{--ink:#eee6d5;--muted:#a6aa9d;--gold:#d1b274;--line:#d1b27435;--surface:#20251f;position:fixed;inset:0;z-index:2147483000;pointer-events:none;color:var(--ink);font:14px/1.5 system-ui,sans-serif}*{box-sizing:border-box}button,input,summary{font:inherit}button{cursor:pointer;touch-action:manipulation;border:1px solid var(--line);border-radius:7px;color:var(--ink);background:#ffffff08;min-height:42px;padding:9px 14px}button:hover{background:#ffffff14}button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--gold);outline-offset:3px}button:disabled{opacity:.4;cursor:default}[hidden]{display:none!important}
.launcher{pointer-events:auto;position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));background:#20251fed;box-shadow:0 3px 15px #0004;font-size:12px;min-height:36px}.overlay{pointer-events:auto;position:fixed;inset:0;display:grid;place-items:center;background:#000a;backdrop-filter:blur(5px);padding:20px}.panel{display:flex;flex-direction:column;gap:14px;width:min(900px,100%);max-height:calc(100dvh - 40px);background:linear-gradient(145deg,#283027,#171d18);border:1px solid #c8b07866;border-radius:16px;padding:26px;box-shadow:0 28px 90px #0009;overflow:auto}header{position:relative;text-align:center;padding:0 70px}.eyebrow{font-family:STKaiti,serif;color:var(--gold);font-size:12px;letter-spacing:3px}h2{font-family:STKaiti,'Noto Serif SC',serif;font-size:28px;font-weight:500;letter-spacing:6px;margin:3px 0}p{margin:0}.subtitle,.muted{color:var(--muted);font-size:12px}.close{position:absolute;right:0;top:8px;min-height:36px;font-size:12px}.tabs{display:flex;justify-content:center;gap:6px;flex-wrap:wrap;border-block:1px solid var(--line);padding:12px 0}.tabs button{border-color:transparent;color:var(--muted);font-size:13px;min-height:36px;padding:6px 11px}.tabs button[aria-pressed=true]{color:#f4ddb0;border-color:var(--line);background:#b89c5625}input{min-height:42px;border:1px solid var(--line);background:#0002;color:var(--ink);border-radius:7px;padding:9px 12px}.search{width:100%;flex-shrink:0}.list{overflow:auto;min-height:110px;max-height:42dvh;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;gap:10px;padding:2px}.pack{display:flex;align-items:flex-start;gap:12px;padding:15px;border:1px solid #ffffff13;border-radius:10px;background:#ffffff04}.pack input{min-height:0;width:18px;height:18px;flex-shrink:0;margin:5px 0 0;accent-color:var(--gold)}.detail{flex:1;min-width:0}h3{margin:0 0 5px;font-family:STKaiti,serif;font-size:17px;font-weight:500}.dependencies{font-size:11px;color:#8f9c8b;margin-top:5px}.pack-actions{display:flex;flex-direction:column;gap:6px}.pack-actions button{font-size:12px;padding:7px 10px;min-height:34px}.error{color:#efa59a;font-size:12px;overflow-wrap:anywhere}.empty{grid-column:1/-1;color:var(--muted);text-align:center;padding:35px}.status{text-align:center;font-size:12px;color:var(--muted)}.notice{color:#e0c38b}.selection{font-size:12px;color:var(--muted)}footer{display:flex;align-items:center;justify-content:space-between;gap:15px;border-top:1px solid var(--line);padding-top:14px}.primary{background:#b49755;color:#161d16;font-weight:600;min-width:170px}.primary:hover{background:#d0b475}progress{width:100%;height:7px;accent-color:var(--gold)}small{display:block;color:var(--muted);font-size:11px}.options{font-size:12px;color:var(--muted)}.options summary{cursor:pointer;min-height:32px;text-align:center}.source-row{display:flex;gap:8px;margin:8px 0}.source-row input{flex:1;min-width:0;font-size:12px}.restart{align-self:center;min-width:230px;color:#e6cc93}
@media(max-width:620px){.overlay{padding:10px}.panel{padding:16px;gap:10px;max-height:calc(100dvh - 20px)}header{padding:0 40px}h2{font-size:24px}.eyebrow{font-size:10px}.close{font-size:11px;padding:5px 8px;min-height:32px}.list{grid-template-columns:1fr;max-height:42dvh}.tabs{gap:2px;padding:8px 0}.tabs button{padding:5px 8px;font-size:12px}footer{flex-direction:column;text-align:center;gap:8px}.primary{width:100%}.pack{padding:12px}}
@media(max-height:480px){.panel{gap:8px;padding:14px}.eyebrow,.subtitle{display:none}h2{font-size:21px;margin:0}.close{top:0}.tabs{padding:5px 0}.tabs button{min-height:30px}.list{max-height:36dvh;min-height:80px}footer{padding-top:7px}.status{font-size:11px}.search{min-height:34px;padding:5px 10px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
.panel:focus{outline:none}
@media(max-height:520px){.overlay{padding:10px}.panel{height:calc(100dvh - 20px);max-height:calc(100dvh - 20px);padding:12px;gap:6px}.list{flex:1 1 auto;max-height:none;min-height:100px}.pack{padding:9px;gap:9px}.pack-actions button{min-height:29px;padding:4px 9px}h3{font-size:15px;margin-bottom:2px}.tabs{flex-shrink:0;padding:3px 0}.tabs button{min-height:30px}.search{min-height:30px}footer{flex-direction:row;flex-shrink:0;padding-top:5px}.primary{width:auto;min-height:36px}.options{flex-shrink:0}.options summary{min-height:24px}}
`;
