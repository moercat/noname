import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const mobileRoot = resolve(import.meta.dirname, "..");
const workspaceRoot = resolve(mobileRoot, "../..");
const coreRoot = resolve(workspaceRoot, "apps/core");
export const resourceWebDir = resolve(mobileRoot, "build/resource-web");

interface Pack {
	id: string;
	name: string;
	category: string;
	kind: string;
	key: string;
	bundled: boolean;
	requires: string[];
	files: Record<string, { sha256: string; size: number }>;
	size: number;
	archive?: string;
	sha256?: string;
	downloadSize?: number;
}

/** Generate lossless optional packs, retaining upstream file paths and original bytes. */
export async function prepareResourcePacks(distDir: string) {
	const rules = JSON.parse(await readFile(resolve(coreRoot, "game/resource-packs.json"), "utf8"));
	const gradle = await readFile(resolve(mobileRoot, "native/android/app/build.gradle.kts"), "utf8");
	const version = gradle.match(/versionName\s*=\s*"([^"]+)"/)?.[1];
	if (!version) throw new Error("Missing Android versionName");
	const release = `v${version}`;
	const output = resolve(mobileRoot, "build/resource-packs", release);
	await rm(resourceWebDir, { recursive: true, force: true });
	await rm(output, { recursive: true, force: true });
	await mkdir(resourceWebDir, { recursive: true });
	await mkdir(output, { recursive: true });
	const sandbox = { window: {} as any };
	runInNewContext(await readFile(resolve(distDir, "game/package.js"), "utf8"), sandbox);
	const catalog = sandbox.window.noname_package;
	const packs = new Map<string, Pack>();
	const add = (id: string, name: string, category: string, kind = "media", key = "", bundled = false, requires: string[] = []) => {
		const pack: Pack = { id, name, category, kind, key, bundled, requires, files: {}, size: 0 };
		packs.set(id, pack);
		return pack;
	};
	const available = new Set((await walk(distDir)).map(file => relative(distDir, file).replaceAll("\\", "/")));
	const assignments = new Map<string, Set<string>>();
	const assign = (pack: Pack, path: string) => {
		if (!available.has(path)) return;
		if (!assignments.has(path)) assignments.set(path, new Set());
		assignments.get(path)!.add(pack.id);
	};
	const characters: Record<string, any> = {};
	for (const [key, name] of Object.entries(catalog.character) as [string, string][]) {
		const images = add(`character-${key}`, `${name} · 原图`, "character", "character", key, rules.bundledCharacters.includes(key));
		const voices = add(`voice-${key}`, `${name} · 语音`, "voice");
		const data = (await import(pathToFileURL(resolve(coreRoot, `character/${key}/character.js`)).href)).default;
		Object.assign(characters, data);
		const tokens = new Set<string>(Object.keys(data));
		for (const [id, info] of Object.entries(data) as [string, any][]) {
			assign(images, `image/character/${id}.jpg`);
			for (const skill of info.skills || []) tokens.add(skill);
			if (typeof info.img === "string") assign(images, info.img);
			for (const alias of info.dieAudios || []) tokens.add(String(alias));
			for (const alias of info.trashBin || []) {
				if (typeof alias === "string" && alias.startsWith("character:")) assign(images, `image/character/${alias.slice(10)}.jpg`);
			}
		}
		const voicePath = resolve(coreRoot, `character/${key}/voices.js`);
		try {
			const voiceData = (await import(pathToFileURL(voicePath).href)).default;
			for (const token of Object.keys(voiceData)) {
				const clean = token.replace(/^#/, "");
				if (clean.endsWith(":die")) tokens.add(clean.slice(0, -4));
				else tokens.add(clean);
			}
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND") throw error;
		}
		const texts = await Promise.all((await walk(resolve(coreRoot, `character/${key}`))).filter(path => path.endsWith(".js")).map(path => readFile(path, "utf8")));
		for (const text of texts) {
			for (const match of text.matchAll(/(?:image\/(?:character|background|mode)\/)[\w./-]+\.(?:jpg|png|webp|gif)/g)) assign(images, match[0]);
			for (const match of text.matchAll(/\baudio\s*:\s*["'](?:die:)?([\w-]+)["']/g)) tokens.add(match[1]);
		}
		for (const token of tokens) {
			assign(voices, `audio/die/${token}.mp3`);
			assign(voices, `audio/skill/${token}.mp3`);
			for (let i = 1; i <= 10; i++) {
				assign(voices, `audio/skill/${token}${i}.mp3`);
				assign(voices, `audio/die/${token}${i}.mp3`);
			}
		}
	}
	for (const [key, name] of Object.entries(catalog.mode) as [string, string][]) {
		const pack = add(`mode-${key}`, `${name}模式`, "mode", "mode", key, rules.bundledModes.includes(key), rules.modeDependencies[key] || []);
		for (const path of available) if (path.startsWith(`image/mode/${key}/`)) assign(pack, path);
		if (key === "guozhan") for (const path of available) if (path.startsWith("image/character/gz_")) assign(pack, path);
	}
	const extras = [
		["images-extra", "其他武将原图", "character", "image/character/"],
		["voices-extra", "其他武将语音", "voice", "audio/skill/"],
		["deaths-extra", "其他阵亡语音", "voice", "audio/die/"],
		["backgrounds", "背景原图", "appearance", "image/background/"],
		["emotions", "动态表情", "appearance", "image/emotion/"],
		["pointers", "指示特效", "appearance", "image/pointer/"],
		["zhanfa", "战法原图", "appearance", "image/zhanfa/"],
		["olxushao", "许劭原图", "appearance", "image/olxushao/"],
		["flappybird", "小游戏素材", "appearance", "image/flappybird/"],
	];
	for (const [id, name, category] of extras) add(id, name, category);
	for (const path of available)
		if (path.startsWith("audio/background/")) {
			const key = path
				.split("/")
				.at(-1)!
				.replace(/\.[^.]+$/, "");
			const pack = add(`music-${key}`, catalog.music?.[key] || key.replace(/^(music_|effect_)/, ""), "music");
			assign(pack, path);
		}
	for (const name of await readdir(resolve(distDir, "extension"))) {
		if (["boss", "cardpile", "coin"].includes(name)) continue;
		const key = createHash("sha256").update(name).digest("hex").slice(0, 12);
		const pack = add(`extension-${key}`, name, "extension", "extension", name);
		for (const path of available) if (path.startsWith(`extension/${name}/`)) assign(pack, path);
	}
	for (const id of rules.bundledPortraits) {
		assign(packs.get("mode-tavern")!, `image/character/${id}.jpg`);
		if (characters[id]?.img) assign(packs.get("mode-tavern")!, characters[id].img);
	}
	for (const path of available) if (path.startsWith("image/character/default_silhouette_")) assign(packs.get("character-standard")!, path);
	for (const path of available) {
		if (assignments.has(path)) continue;
		for (const [id, , , prefix] of extras)
			if (path.startsWith(prefix)) {
				assign(packs.get(id)!, path);
				break;
			}
	}
	// Shared paths bundled for the basic offline experience need no duplicate downloads.
	const bundled = new Set<string>();
	for (const [path, ids] of assignments) if ([...ids].some(id => packs.get(id)!.bundled)) bundled.add(path);
	let baseBytes = 0;
	let index = 0;
	const paths = [...available].sort();
	await Promise.all(
		Array.from({ length: 8 }, async () => {
			while (index < paths.length) {
				const name = paths[index++];
				if (name.endsWith(".map") || name.startsWith(".")) continue;
				const source = resolve(distDir, name);
				const size = (await stat(source)).size;
				const owners = assignments.get(name);
				if (!owners || bundled.has(name)) {
					const target = resolve(resourceWebDir, name);
					await mkdir(dirname(target), { recursive: true });
					await cp(source, target);
					baseBytes += size;
				} else {
					const sha256 = await digest(source);
					for (const id of owners) {
						packs.get(id)!.files[name] = { size, sha256 };
						packs.get(id)!.size += size;
					}
				}
			}
		})
	);
	const config = JSON.parse(await readFile(resolve(resourceWebDir, "game/config.json"), "utf8"));
	config.characters = rules.bundledCharacters;
	config.background_music = "music_off";
	config.show_splash = "always";
	config.extension_auto_import = true;
	await writeFile(resolve(resourceWebDir, "game/config.json"), JSON.stringify(config));
	const catalogPacks = [...packs.values()].filter(pack => pack.bundled || pack.kind !== "media" || Object.keys(pack.files).length);
	const spec = resolve(output, "packaging.json");
	await writeFile(spec, JSON.stringify({ distDir, output, packs: catalogPacks }));
	execFileSync("python3", [resolve(mobileRoot, "scripts/zip-resource-packs.py"), spec], { stdio: "inherit", cwd: mobileRoot });
	const manifest = JSON.parse(await readFile(spec, "utf8"));
	const revision = createHash("sha256").update(JSON.stringify(manifest.packs)).digest("hex").slice(0, 16);
	const source = process.env.NONAME_PACK_SOURCE ?? `${rules.releaseBaseUrl}${release}/`;
	const result = { schemaVersion: 1, revision, release, source, packs: manifest.packs };
	await writeFile(resolve(resourceWebDir, "resource-packs.json"), JSON.stringify(result));
	await writeFile(resolve(output, "resource-packs.json"), JSON.stringify(result));
	console.log(`Base assets ${(baseBytes / 1048576).toFixed(1)} MiB; ${catalogPacks.length} content packs; original files preserved.`);
	console.log(`Resource packs: ${output}`);
}

async function walk(dir: string): Promise<string[]> {
	const entries = await readdir(dir, { withFileTypes: true });
	return (await Promise.all(entries.map(entry => (entry.isDirectory() ? walk(resolve(dir, entry.name)) : [resolve(dir, entry.name)])))).flat();
}

async function digest(path: string) {
	const hash = createHash("sha256");
	for await (const data of createReadStream(path)) hash.update(data);
	return hash.digest("hex");
}
