/** Android end-to-end verification using the actual pack downloader and local original archives. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const mobile = path.resolve(import.meta.dirname, "..");
const build = path.join(mobile, "build");
const packDir = path.join(build, "resource-packs/v1.11.8-hexrogue-tavern.2");
const manifest = JSON.parse(fs.readFileSync(path.join(packDir, "resource-packs.json"), "utf8"));
const adbPath = path.join(process.env.ANDROID_HOME || path.join(process.env.HOME, "Library/Android/sdk"), "platform-tools/adb");
const device = process.env.NONAME_EMULATOR || "emulator-5554";
const adb = (...args) => execFileSync(adbPath, ["-s", device, ...args], { encoding: "utf8" }).trim();
const { chromium } = require(process.env.NONAME_PLAYWRIGHT || path.join(process.env.HOME, ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [];
const requests = [];
let browser, page;
let corrupt = false;
let slow = false;
const failurePack = manifest.packs.find(pack => pack.id === "voice-extra");
const slowPack = manifest.packs.find(pack => pack.id === "character-refresh");
const server = http.createServer((req, res) => {
	const name = decodeURIComponent(req.url.split("?")[0]).slice(1);
	const entry = manifest.packs.find(pack => pack.archive === name);
	if (!entry) {
		res.writeHead(404);
		res.end();
		return;
	}
	const file = path.join(packDir, name);
	const size = fs.statSync(file).size;
	const start = Number(req.headers.range?.match(/^bytes=(\d+)-$/)?.[1] || 0);
	requests.push({ id: entry.id, start });
	res.writeHead(start ? 206 : 200, { "Content-Type": "application/zip", "Content-Length": size - start, "Accept-Ranges": "bytes", ...(start ? { "Content-Range": `bytes ${start}-${size - 1}/${size}` } : {}) });
	if (corrupt && entry.id === failurePack.id) {
		const payload = fs.readFileSync(file).subarray(start);
		payload[payload.length - 1] ^= 1;
		res.end(payload);
		return;
	}
	if (slow && entry.id === slowPack.id) {
		let offset = start;
		const descriptor = fs.openSync(file, "r");
		const timer = setInterval(() => {
			const bytes = Buffer.alloc(Math.min(65536, size - offset));
			fs.readSync(descriptor, bytes, 0, bytes.length, offset);
			offset += bytes.length;
			res.write(bytes);
			if (offset >= size) {
				clearInterval(timer);
				res.end();
			}
		}, 50);
		res.on("close", () => {
			clearInterval(timer);
			fs.closeSync(descriptor);
		});
		return;
	}
	const input = fs.createReadStream(file, { start });
	input.pipe(res);
	res.on("close", () => input.destroy());
});

async function connect() {
	for (let attempt = 0; attempt < 40; attempt++) {
		try {
			const pid = adb("shell", "pidof", "com.libnoname.noname");
			adb("forward", "tcp:9224", `localabstract:webview_devtools_remote_${pid}`);
			browser = await chromium.connectOverCDP("http://127.0.0.1:9224");
			page = browser.contexts()[0].pages()[0];
			page.on("dialog", dialog => dialog.accept());
			await page.waitForFunction(() => window.Capacitor?.Plugins.ContentPacks && document.querySelector("#noname-content-packs"), { timeout: 15000 });
			return;
		} catch (error) {
			await browser?.close();
			if (attempt === 39) throw error;
			await delay(300);
		}
	}
}
const native = (method, options = {}) => page.evaluate(({ method, options }) => window.Capacitor.nativePromise("ContentPacks", method, options), { method, options });
async function waitPack(id, status, timeout = 45000) {
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		const pack = (await native("getState")).packs.find(pack => pack.id === id);
		if (pack.status === status) return pack;
		if (pack.status === "failed" && status !== "failed") throw Error(pack.error);
		await delay(150);
	}
	throw Error(`Timed out waiting for ${id}: ${status}`);
}
async function restart() {
	await browser.close();
	browser = undefined;
	adb("shell", "am", "force-stop", "com.libnoname.noname");
	adb("shell", "am", "start", "-n", "com.libnoname.noname/.MainActivity");
	await connect();
	await page.waitForFunction(() => document.querySelector("#splash"), { timeout: 20000 });
}
function pass(label) {
	checks.push(label);
	console.log(`PASS: ${label}`);
}

(async () => {
	assert.match(device, /^emulator-/);
	assert.equal(adb("shell", "getprop", "ro.kernel.qemu"), "1");
	await new Promise(resolve => server.listen(8792, "127.0.0.1", resolve));
	await connect();
	await page.waitForFunction(() => document.querySelector("#splash") || document.querySelector("#arena"), undefined, { timeout: 30000 });
	await page.evaluate(async () => {
		const { game } = await import("/noname.js");
		game.saveConfig("show_splash", "always");
		game.saveConfig("new_tutorial", true);
	});
	await native("setSource", { url: "http://10.0.2.2:8792/" });
	await assert.rejects(native("setSource", { url: "http://10.example.com/" }));
	await native("setSource", { url: "http://10.0.2.2:8792/" });
	let state = await native("getState");
	for (const id of ["mode-tafang", "mode-chess", "voice-extra", "character-refresh"]) {
		const pack = state.packs.find(pack => pack.id === id);
		if (pack.installed || pack.status === "paused" || pack.status === "failed") await native("remove", { id });
	}
	await restart();
	await page.locator("#noname-content-packs .launcher").click();
	await page.getByRole("button", { name: "武将包", exact: true }).click();
	await page.getByRole("searchbox", { name: "搜索资源包" }).fill("经典神将");
	assert.equal(await page.locator("#noname-content-packs article").count(), 1);
	await page.getByRole("searchbox").fill("");
	await page.screenshot({ path: path.join(build, "resource-center-landscape.png") });
	assert.equal(
		await page.locator("#noname-content-packs .panel").evaluate(el => {
			const r = el.getBoundingClientRect();
			return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
		}),
		true
	);
	pass("Resource categories, search, centered viewport layout and local source validation");
	await page.getByRole("button", { name: "关闭资源中心" }).click();
	await native("download", { ids: ["mode-tafang", "character-extra", "voice-standard"] });
	await waitPack("mode-tafang", "restart");
	assert.equal((await native("getState")).packs.find(pack => pack.id === "mode-chess").installed, true);
	await assert.rejects(native("remove", { id: "mode-chess" }), /依赖/);
	pass("Mode dependencies download first; installed dependents prevent unsafe removal");
	corrupt = true;
	await native("download", { ids: [failurePack.id] });
	await waitPack(failurePack.id, "failed");
	assert.equal((await native("getState")).packs.find(pack => pack.id === failurePack.id).installed, false);
	corrupt = false;
	await native("download", { ids: [failurePack.id] });
	await waitPack(failurePack.id, "restart");
	pass("Corrupted archive rejected; retry downloads and verifies original archive");
	slow = true;
	await native("download", { ids: [slowPack.id] });
	while ((await native("getState")).packs.find(pack => pack.id === slowPack.id).received < 131072) await delay(75);
	await native("pause", { id: slowPack.id });
	const paused = await waitPack(slowPack.id, "paused");
	assert.ok(paused.received > 0);
	await delay(200);
	await native("download", { ids: [slowPack.id] });
	await waitPack(slowPack.id, "restart");
	assert.ok(requests.some(request => request.id === slowPack.id && request.start > 0));
	pass("Pause and continue use HTTP Range; completed content stays inactive until restart");
	assert.equal((await native("getState")).packs.find(pack => pack.id === slowPack.id).active, false);
	await restart();
	state = await native("getState");
	assert.equal(state.packs.find(pack => pack.id === slowPack.id).active, true);
	const engine = await page.evaluate(async () => {
		const { lib } = await import("/noname.js");
		return { characters: lib.config.characters, modes: lib.config.all.mode };
	});
	assert.ok(engine.characters.includes("refresh"));
	assert.ok(engine.modes.includes("tafang"));
	const file = Object.keys(slowPack.files)[0];
	const actual = await page.evaluate(async file => {
		const response = await fetch(`/${file}`);
		return { status: response.status, size: (await response.arrayBuffer()).byteLength };
	}, file);
	assert.equal(actual.status, 200);
	assert.equal(actual.size, slowPack.files[file].size);
	pass("Restart activates selected mode/character packs; original-path resources resolve from installed storage");
	await restart();
	assert.equal(await page.evaluate(async () => (await import("/noname.js")).lib.config.characters.includes("refresh")), true);
	pass("Installed character selection persists across repeated process restarts");
	await native("remove", { id: slowPack.id });
	assert.equal((await native("getState")).packs.find(pack => pack.id === slowPack.id).active, true);
	assert.equal(await page.evaluate(async file => (await fetch(`/${file}`)).status, file), 200);
	await restart();
	assert.equal((await native("getState")).packs.find(pack => pack.id === slowPack.id).active, false);
	pass("Removal preserves active session resources until next restart");
	const extension = manifest.packs.find(pack => pack.key === "玩点论杀" && pack.kind === "extension");
	state = await native("getState");
	if (!state.packs.find(pack => pack.id === extension.id).installed) {
		await native("download", { ids: [extension.id] });
		await waitPack(extension.id, "restart");
	}
	await restart();
	assert.equal(
		await page.evaluate(async () => {
			const { lib } = await import("/noname.js");
			return lib.config.extensions.includes("玩点论杀") && lib.config.extension_玩点论杀_enable && !!lib.extensionPack["玩点论杀"];
		}),
		true
	);
	await restart();
	assert.equal(await page.evaluate(async () => (await import("/noname.js")).lib.config.extension_玩点论杀_enable), true);
	pass("Downloaded extension registers through upstream loader and remains enabled across repeated restarts");
	fs.writeFileSync(path.join(build, "resource-packs-playtest.json"), JSON.stringify({ passed: true, checks, requests }, null, 2));
})()
	.catch(error => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await browser?.close();
		server.closeAllConnections();
		server.close();
	});
