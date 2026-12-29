// @ts-nocheck
import { lib, game, ui, get, ai, _status } from "noname";

export const type = "mode";

const mode = {
	name: "hexrogue",
	splash: "image/splash/style1/brawl.jpg",
	start: [
		async () => {
			_status.mode = "hexrogue";
			ui.auto.hide();
			ui.arena.classList.add("hexrogue");
			game.prepareArena(2);
			lib.init.onfree();

			const candidates = Object.keys(lib.character).filter(name => {
				const info = lib.character[name];
				return info && !lib.filter.characterDisabled(name) && !info.isBoss && !info.isHiddenBoss && !info.isUnseen && !name.startsWith("gz_") && !name.startsWith("stone_");
			});
			if (candidates.length < 8) {
				throw new Error("海克斯试炼需要至少8名可用武将");
			}

			const saved = lib.storage.hexrogue;
			let resume = false;
			if (saved && saved.playerName && saved.stage > 0 && Array.isArray(saved.rewards)) {
				resume = confirm(`检测到未完成的海克斯试炼（已通过${saved.stage}关），是否继续？`);
			}
			if (resume) {
				_status.hexrogue = {
					stage: saved.stage,
					playerName: saved.playerName,
					rewards: saved.rewards.slice(0),
					allCharacters: candidates,
					enemyPool: candidates.filter(name => name !== saved.playerName),
				};
			} else {
				game.save("hexrogue");
				_status.hexrogue = {
					stage: 0,
					playerName: null,
					rewards: [],
					allCharacters: candidates,
					enemyPool: candidates.slice(0),
				};
			}

			ui.hexrogueInfo = ui.create.div(".touchinfo.left", ui.window);
			game.hexrogueUpdateInfo();
		},
		async () => {
			const state = _status.hexrogue;
			if (!state.playerName) {
				const list = state.allCharacters
					.slice()
					.sort(() => Math.random() - 0.5)
					.slice(0, 6);
				const dialog = ui.create.dialog("选择你的试炼英雄", [list, "character"]);
				const result = await game.me.chooseButton({ dialog, forced: true }).forResult();
				dialog.close();
				state.playerName = result.links[0];
				state.enemyPool.remove(state.playerName);
			}

			game.zhu = game.me;
			game.fan = game.players[1];
			game.me.init(state.playerName);
			game.me.identity = "zhu";
			game.me.side = true;
			game.me.identityShown = true;
			game.me.ai.shown = 1;
			game.me.setIdentity();
			for (const reward of state.rewards) {
				game.hexrogueApplyReward(game.me, reward, false);
			}
			await game.hexrogueResetEnemy();

			game.me.dieAfter = () => {};
			game.me.dieAfter2 = () => {
				game.save("hexrogue");
				game.over(false);
			};
			game.fan.dieAfter = () => {};
			game.fan.dieAfter2 = () => game.hexrogueReward();
		},
		async event => {
			game.syncState();
			await event.trigger("gameStart");
			await game.gameDraw(game.me, 4);
			game.phaseLoop(game.me);
		},
	],
	game: {
		canReplaceViewpoint: () => true,
		hexrogueUpdateInfo() {
			if (!ui.hexrogueInfo || !_status.hexrogue) {
				return;
			}
			const state = _status.hexrogue;
			ui.hexrogueInfo.innerHTML = `海克斯试炼 · 第${state.stage + 1}关`;
		},
		hexrogueSave() {
			const state = _status.hexrogue;
			if (!state) {
				return;
			}
			game.save("hexrogue", {
				stage: state.stage,
				playerName: state.playerName,
				rewards: state.rewards.slice(0),
			});
		},
		hexrogueApplyReward(player, reward, popup = true) {
			if (reward.startsWith("hex_rune_")) {
				if (!player.hasSkill(reward)) {
					player.addSkill(reward, false, false);
				}
				player.addMark(reward, 1, popup);
			} else {
				player.addSkill(reward, false, false);
			}
		},
		hexroguePickEnemy() {
			const state = _status.hexrogue;
			if (!state.enemyPool.length) {
				state.enemyPool = state.allCharacters.filter(name => name !== state.playerName);
			}
			const index = Math.floor(Math.random() * state.enemyPool.length);
			return state.enemyPool.splice(index, 1)[0];
		},
		async hexrogueResetEnemy() {
			const state = _status.hexrogue;
			const enemy = game.hexroguePickEnemy();
			const player = game.fan;
			if (player.isDead()) {
				player.revive(null, false);
			}
			const cards = player.getCards("hej");
			if (cards.length) {
				await player.lose({ cards });
			}
			player.uninit();
			player.init(enemy);
			player.identity = "fan";
			player.side = false;
			player.identityShown = true;
			player.ai.shown = 1;
			player.setIdentity();
			const bonus = Math.floor(state.stage / 3);
			if (bonus) {
				player.maxHp += bonus;
				player.hp = player.maxHp;
				player.update();
			}
			await game.triggerEnter(player);
			game.hexrogueUpdateInfo();
		},
		hexrogueReward() {
			const next = game.createEvent("hexrogueReward", false);
			next.player = game.me;
			next.setContent(async (event, trigger, player) => {
				const state = _status.hexrogue;
				state.stage++;
				const choices = game.hexrogueBuildRewards(player);
				const dialog = ui.create.dialog(`第${state.stage}关奖励 · 三选一`, "forcebutton");
				dialog.add([choices.map(choice => [choice.id, `<div class="popup text center" style="width:calc(100% - 10px);display:inline-block"><b>${choice.label}</b><br><span>${choice.info}</span></div>`]), "textbutton"]);
				const result = await player.chooseButton({ dialog, forced: true }).forResult();
				dialog.close();
				const reward = choices.find(choice => choice.id === result.links?.[0]) || choices[0];
				game.hexrogueApplyReward(player, reward.id);
				state.rewards.push(reward.id);
				game.log(player, "获得了", reward.label);
				game.hexrogueSave();
				await game.hexrogueResetEnemy();
			});
			return next;
		},
		hexrogueBuildRewards(player) {
			const skillPool = ["yingzi", "qicai", "paoxiao", "longdan", "wusheng", "jizhi", "xiaoji", "jianxiong", "lianying"].filter(skill => !player.hasSkill(skill));
			const runePool = ["hex_rune_vitality", "hex_rune_bloodlust", "hex_rune_guard"];
			const pool = [...skillPool.map(id => ({ id, label: `技能·${get.translation(id)}`, info: lib.translate[`${id}_info`] || "获得一个永久技能" })), ...runePool.map(id => ({ id, label: `符文·${get.translation(id)}`, info: lib.translate[`${id}_info`] || "获得一枚可叠加符文" }))].sort(() => Math.random() - 0.5);
			const choices = pool.slice(0, 3);
			if (choices.length < 3) {
				throw new Error("海克斯试炼奖励池不足三项");
			}
			return choices;
		},
	},
	get: {
		rawAttitude(from, to) {
			if (from === to) {
				return 10;
			}
			return from.identity === to.identity ? 10 : -10;
		},
	},
	skill: {
		hex_rune_vitality: {
			mark: true,
			marktext: "生",
			intro: { content: "每个符文使准备阶段回复1点体力" },
			trigger: { player: "phaseBeginStart" },
			forced: true,
			filter: (event, player) => player.countMark("hex_rune_vitality") > 0 && player.isDamaged(),
			async content(event, trigger, player) {
				await player.recover(player.countMark("hex_rune_vitality"));
			},
		},
		hex_rune_bloodlust: {
			mark: true,
			marktext: "狂",
			intro: { content: "每个符文使你造成的伤害+1" },
			trigger: { source: "damageBegin1" },
			forced: true,
			filter: (event, player) => player.countMark("hex_rune_bloodlust") > 0,
			content(event, trigger, player) {
				trigger.num += player.countMark("hex_rune_bloodlust");
			},
		},
		hex_rune_guard: {
			mark: true,
			marktext: "御",
			intro: { content: "每个符文使你受到的伤害-1" },
			trigger: { player: "damageBegin1" },
			forced: true,
			filter: (event, player) => player.countMark("hex_rune_guard") > 0,
			content(event, trigger, player) {
				trigger.num = Math.max(0, trigger.num - player.countMark("hex_rune_guard"));
			},
		},
	},
	translate: {
		hexrogue: "海克斯试炼",
		hex_rune_vitality: "生机符文",
		hex_rune_vitality_info: "每个符文使准备阶段回复1点体力。",
		hex_rune_bloodlust: "狂战符文",
		hex_rune_bloodlust_info: "每个符文使你造成的伤害增加1点。",
		hex_rune_guard: "坚壁符文",
		hex_rune_guard_info: "每个符文使你受到的伤害减少1点。",
	},
};

export default mode;
