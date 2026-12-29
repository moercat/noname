// @ts-nocheck
import { lib, game, ui, get, ai, _status } from "noname";

export const type = "mode";

const mode = {
	name: "tavern",
	splash: "image/splash/style1/stone.jpg",
	start: async () => {
		_status.mode = "tavern";
		ui.auto.hide();
		ui.arena.classList.add("tavern");
		game.prepareArena(2);
		lib.init.onfree();

		game.me = game.players[0];
		game.enemy = game.players[1];
		game.playerMap = {};
		for (const player of game.players) {
			game.playerMap[player.dataset.position] = player;
		}
		game.me.side = true;
		game.enemy.side = false;
		game.me.identity = "zhu";
		game.enemy.identity = "fan";
		game.me.identityShown = true;
		game.enemy.identityShown = true;
		game.me.setIdentity();
		game.enemy.setIdentity();

		_status.tavern = {
			round: 0,
			gold: 3,
			tier: 1,
			heroHp: 30,
			shop: [],
			shopLocked: false,
			freeRefresh: false,
			playerBoard: [],
			enemyBoard: [],
			hero: null,
		};
		game.tavernInitLeader(game.me);
		game.tavernInitLeader(game.enemy);
		game.tavernCreateUi();

		game.tavernSetPhase("选择英雄");
		await game.tavernChooseHero();
		await game.triggerEnter(game.me);
		await game.triggerEnter(game.enemy);
		while (_status.tavern.heroHp > 0) {
			game.tavernStartRound();
			await game.tavernShopPhase();
			game.tavernPrepareEnemy();
			await game.tavernBattle();
		}
	},
	game: {
		canReplaceViewpoint: () => true,
		tavernHeroPool: [
			{
				id: "caocao",
				name: "曹操",
				passive: "魏武：每回合额外获得1金币",
				gold: 1,
			},
			{
				id: "zhugeliang",
				name: "诸葛亮",
				passive: "神算：每回合第一次刷新酒馆免费",
				freeRefresh: true,
			},
			{
				id: "lvbu",
				name: "吕布",
				passive: "飞将：战斗中你的随从攻击力+2",
				combatAttack: 2,
			},
		],
		tavernRaceThresholds: {
			魏: [
				{ count: 2, attack: 1, hp: 2 },
				{ count: 4, attack: 2, hp: 4 },
			],
			蜀: [
				{ count: 2, attack: 2, hp: 1 },
				{ count: 4, attack: 4, hp: 2 },
			],
			吴: [
				{ count: 2, attack: 1, hp: 1 },
				{ count: 4, attack: 3, hp: 3 },
			],
			群: [
				{ count: 2, attack: 2, hp: 0 },
				{ count: 4, attack: 4, hp: 0 },
			],
		},
		tavernEquipmentPool: [
			{ id: "iron", character: "xiahoudun", name: "精铁护甲", attack: 0, hp: 4, text: "+4生命" },
			{ id: "spear", character: "machao", name: "破阵长矛", attack: 3, hp: 0, text: "+3攻击" },
			{ id: "warhorse", character: "lvbu", name: "赤兔战马", attack: 2, hp: 2, text: "+2攻击，+2生命" },
			{ id: "talisman", character: "zhugeliang", name: "军师符", attack: 1, hp: 3, text: "+1攻击，+3生命" },
		],
		tavernMinionPool: [
			{ character: "std_panfeng", name: "潘凤", race: "群", attack: 2, hp: 4, tier: 1 },
			{ character: "ganfuren", name: "甘夫人", race: "蜀", attack: 1, hp: 5, tier: 1 },
			{ character: "xuzhu", name: "许褚", race: "魏", attack: 3, hp: 3, tier: 1 },
			{ character: "dianwei", name: "典韦", race: "魏", attack: 2, hp: 6, tier: 1 },
			{ character: "weiyan", name: "魏延", race: "蜀", attack: 3, hp: 3, tier: 1 },
			{ character: "ganning", name: "甘宁", race: "吴", attack: 3, hp: 4, tier: 2 },
			{ character: "zhenji", name: "甄姬", race: "魏", attack: 2, hp: 6, tier: 2 },
			{ character: "machao", name: "马超", race: "蜀", attack: 4, hp: 4, tier: 2 },
			{ character: "lvmeng", name: "吕蒙", race: "吴", attack: 4, hp: 3, tier: 2 },
			{ character: "diaochan", name: "貂蝉", race: "群", attack: 3, hp: 5, tier: 2 },
			{ character: "zhangliao", name: "张辽", race: "魏", attack: 4, hp: 5, tier: 3 },
			{ character: "huangyueying", name: "黄月英", race: "蜀", attack: 3, hp: 7, tier: 3 },
			{ character: "zhouyu", name: "周瑜", race: "吴", attack: 5, hp: 5, tier: 3 },
			{ character: "taishici", name: "太史慈", race: "吴", attack: 6, hp: 4, tier: 3 },
			{ character: "simayi", name: "司马懿", race: "魏", attack: 4, hp: 8, tier: 3 },
			{ character: "guanyu", name: "关羽", race: "蜀", attack: 6, hp: 6, tier: 4 },
			{ character: "zhangfei", name: "张飞", race: "蜀", attack: 7, hp: 5, tier: 4 },
			{ character: "sunquan", name: "孙权", race: "吴", attack: 5, hp: 8, tier: 4 },
			{ character: "caocao", name: "曹操", race: "魏", attack: 6, hp: 7, tier: 4 },
			{ character: "zhurong", name: "祝融", race: "群", attack: 8, hp: 5, tier: 4 },
		],
		tavernInitLeader(leader) {
			leader.maxHp = 30;
			leader.hp = 30;
			leader.tavernBoard = [];
			leader.forcemin = false;
			leader.setIdentity();
			leader.node.identity.style.display = "";
			leader.node.identity.firstChild.innerHTML = leader === game.me ? "我方" : "敌方";
			leader.node.identity.dataset.color = leader === game.me ? "zhu" : "fan";
		},
		tavernCreateUi() {
			if (ui.tavernHud) {
				return;
			}
			if (!document.getElementById("tavern-ui-style")) {
				const style = document.createElement("style");
				style.id = "tavern-ui-style";
				style.textContent = [".tavern-ui{position:fixed;inset:0;z-index:5;pointer-events:none;font-family:STKaiti,STFangsong,'Noto Serif SC',serif;color:#fff4d0;text-shadow:0 2px 4px #000;}", ".tavern-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;max-width:calc(100% - 120px);padding:8px 14px;border:1px solid rgba(250,210,120,.45);border-radius:14px;background:linear-gradient(120deg,rgba(30,20,18,.88),rgba(77,45,26,.84));box-shadow:0 6px 20px rgba(0,0,0,.32);font-size:15px;white-space:nowrap;}", ".tavern-status strong{color:#ffd66d;font-size:17px;}", ".tavern-status .tavern-stat{padding:2px 8px;border-left:1px solid rgba(255,236,185,.24);}", ".tavern-status .tavern-stat:first-child{border-left:0;}", ".tavern-phase{position:absolute;top:14px;right:14px;padding:6px 10px;border:1px solid rgba(255,224,143,.36);border-radius:10px;background:rgba(25,18,16,.72);color:#ffe6a0;font-size:13px;}", ".tavern-toast{position:absolute;left:50%;bottom:18%;transform:translate(-50%,12px);padding:9px 16px;border:1px solid rgba(255,220,120,.48);border-radius:12px;background:rgba(30,19,16,.92);opacity:0;transition:opacity .2s ease,transform .2s ease;font-size:15px;}", ".tavern-toast.show{opacity:1;transform:translate(-50%,0);}", ".tavern-dialog{border:1px solid rgba(255,215,126,.52)!important;border-radius:16px!important;background:linear-gradient(145deg,rgba(30,20,18,.97),rgba(71,41,24,.95))!important;box-shadow:0 16px 42px rgba(0,0,0,.52),inset 0 1px rgba(255,244,205,.16);}", ".tavern-dialog .caption{color:#ffd66d;font-size:20px;letter-spacing:2px;}", ".tavern-dialog .content{padding:6px 8px;}", ".tavern-dialog .button,.tavern-dialog .dialogbutton{border:1px solid rgba(255,226,157,.25)!important;border-radius:10px!important;background:rgba(255,255,255,.08)!important;transition:background .15s ease,transform .15s ease;}", ".tavern-dialog .button:hover,.tavern-dialog .dialogbutton:hover{background:rgba(255,207,94,.2)!important;transform:translateY(-1px);}", ".tavern-choice-card,.tavern-shop-card,.tavern-action-card{padding:8px 10px;line-height:1.45;}", ".tavern-choice-card b,.tavern-shop-card b{display:block;color:#ffe08a;font-size:16px;}", ".tavern-choice-card small,.tavern-shop-card small{display:block;color:#d7c5a3;font-size:12px;}", ".tavern-shop-card .tavern-cost{display:inline-block;margin-top:4px;padding:1px 6px;border-radius:8px;background:rgba(255,193,70,.18);color:#ffdc7b;font-size:12px;}", ".tavern-board-summary{margin:3px 4px 8px;padding:8px 10px;border-left:3px solid #d99b45;border-radius:8px;background:rgba(0,0,0,.22);color:#f4e3bc;line-height:1.5;}", ".tavern-board-summary b{color:#ffd66d;}", ".tavern-dialog .tavern-disabled{opacity:.35;filter:saturate(.4);}", "@media (max-width:700px){.tavern-status{top:8px;max-width:calc(100% - 16px);padding:6px 8px;font-size:12px;gap:3px;}.tavern-status strong{font-size:14px;}.tavern-status .tavern-stat{padding:2px 4px;}.tavern-phase{top:52px;right:8px;font-size:11px;}.tavern-dialog{max-width:calc(100% - 18px)!important;}.tavern-dialog .button,.tavern-dialog .dialogbutton{min-width:72px;}}"].join("");
				document.head.appendChild(style);
				const shopLayoutStyle = document.createElement("style");
				shopLayoutStyle.textContent = ".tavern-shop-dialog{width:min(760px,calc(100% - 24px))!important;height:auto!important;max-height:calc(100vh - 100px)!important}" + ".tavern-shop-dialog .content{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:12px}" + ".tavern-shop-dialog .content>.caption{margin:0!important;min-width:0}" + ".tavern-shop-dialog .content>.caption:nth-child(1),.tavern-shop-dialog .content>.caption:nth-child(2){grid-column:1/-1}" + ".tavern-shop-dialog .content>.caption:nth-child(n+3){display:flex;align-items:stretch}" + ".tavern-shop-dialog .tavern-shop-card,.tavern-shop-dialog .tavern-action-card{width:100%;box-sizing:border-box}" + ".tavern-shop-dialog{height:420px!important;min-height:0!important}.tavern-shop-dialog .content-container{height:100%!important;overflow:visible!important}" + "@media (max-width:700px){.tavern-shop-dialog .content{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.tavern-shop-dialog .content>.caption:nth-child(1),.tavern-shop-dialog .content>.caption:nth-child(2){grid-column:1/-1}}";
				document.head.appendChild(shopLayoutStyle);
				const cardStyle = document.createElement("style");
				cardStyle.textContent = ".tavern-card-dialog{width:min(760px,calc(100% - 24px))!important;height:520px!important;min-height:0!important;text-align:center}" + ".tavern-card-dialog .content-container{height:100%!important;overflow:visible!important}" + ".tavern-card-dialog .content{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:stretch;justify-items:stretch;padding:18px;text-align:center}" + ".tavern-card-dialog .content>.caption:first-child{grid-column:1/-1}" + ".tavern-card-dialog .content>.caption{display:flex;justify-content:center;align-items:stretch;margin:0!important;min-width:0}" + ".tavern-card{width:100%;min-height:220px;box-sizing:border-box;padding:10px;border:1px solid rgba(255,220,135,.28);border-radius:12px;background:linear-gradient(155deg,rgba(76,48,31,.94),rgba(36,25,21,.94));display:flex;flex-direction:column;align-items:center;justify-content:flex-start;text-align:center;box-shadow:inset 0 1px rgba(255,248,215,.1),0 5px 14px rgba(0,0,0,.25)}" + ".tavern-card-art{width:100%;height:128px;border-radius:8px;background-position:center;background-size:cover;background-repeat:no-repeat;box-shadow:inset 0 0 0 1px rgba(255,241,189,.2),0 4px 10px rgba(0,0,0,.28)}" + ".tavern-card-copy{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding-top:8px}" + ".tavern-card-copy b{display:block;color:#ffe08a;font-size:17px;line-height:1.2}" + ".tavern-card-copy small{display:block;color:#ead9b4;font-size:13px;line-height:1.35}" + ".tavern-card-footer{display:inline-block;margin-top:3px;padding:2px 8px;border-radius:9px;background:rgba(255,193,70,.18);color:#ffdc7b;font-size:12px}" + ".tavern-card-dialog .tavern-action-card{width:100%;min-height:58px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,220,135,.22);border-radius:10px;background:rgba(255,255,255,.08);font-size:15px;line-height:1.35}" + ".tavern-card-dialog .tavern-action-card small{display:block;color:#d7c5a3;font-size:12px}" + "@media (max-width:700px){.tavern-card-dialog{height:calc(100vh - 72px)!important;max-height:calc(100vh - 72px)!important}.tavern-card-dialog .content{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:10px}.tavern-card{min-height:185px;padding:7px}.tavern-card-art{height:95px}.tavern-card-copy b{font-size:14px}.tavern-card-copy small{font-size:11px}}";
				document.head.appendChild(cardStyle);
				const responsiveDialogStyle = document.createElement("style");
				// The engine scales the arena and assumes its default dialog dimensions.
				responsiveDialogStyle.textContent = ".tavern-dialog.tavern-card-dialog{left:50%!important;top:45%!important;margin:0!important;transform:translate(-50%,-50%)!important;width:min(760px,calc(100% - 24px))!important;height:min(420px,calc(100% - 130px))!important;max-height:calc(100% - 130px)!important;box-sizing:border-box}" + ".tavern-dialog.tavern-card-dialog>.content-container{height:100%!important;overflow-x:hidden!important;overflow-y:auto!important}" + ".tavern-card-dialog .content{width:100%;box-sizing:border-box}" + "@media (max-width:700px){.tavern-shop-dialog .content>.caption:last-child{grid-column:1/-1}}";
				document.head.appendChild(responsiveDialogStyle);
			}
			const hud = ui.create.div(".tavern-ui", ui.window);
			hud.innerHTML = '<div class="tavern-status"></div><div class="tavern-phase"></div><div class="tavern-toast"></div>';
			ui.tavernHud = hud;
			ui.tavernStatus = hud.querySelector(".tavern-status");
			ui.tavernPhase = hud.querySelector(".tavern-phase");
			ui.tavernToast = hud.querySelector(".tavern-toast");
		},
		tavernSetPhase(phase) {
			if (!ui.tavernHud) {
				game.tavernCreateUi();
			}
			ui.tavernPhase.innerHTML = phase;
		},
		tavernShowToast(text) {
			if (!ui.tavernHud) {
				game.tavernCreateUi();
			}
			ui.tavernToast.innerHTML = text;
			ui.tavernToast.classList.add("show");
			clearTimeout(ui.tavernToastTimer);
			ui.tavernToastTimer = setTimeout(() => ui.tavernToast.classList.remove("show"), 1800);
		},
		tavernGetAssetUrl(character) {
			const base = lib.assetURL || "";
			return (base.endsWith("/") ? base : base + "/") + "image/character/" + character + ".jpg";
		},
		tavernCardHtml(character, name, detail, footer = "") {
			return '<div class="tavern-card">' + '<div class="tavern-card-art" style="background-image:url(&quot;' + game.tavernGetAssetUrl(character) + '&quot;)"></div>' + '<div class="tavern-card-copy"><b>' + name + "</b><small>" + detail + "</small>" + (footer ? '<span class="tavern-card-footer">' + footer + "</span>" : "") + "</div></div>";
		},
		tavernChooseHero: async function () {
			const heroes = game.tavernHeroPool.slice();
			const dialog = ui.create.dialog("选择你的酒馆英雄", "forcebutton");
			dialog.classList.add("tavern-dialog", "tavern-hero-dialog", "tavern-card-dialog");
			dialog.add([heroes.map(hero => [hero.id, game.tavernCardHtml(hero.id, hero.name, hero.passive)]), "textbutton"]);
			const result = await game.me.chooseButton({ dialog, forced: true }).forResult();
			dialog.close();
			const hero = heroes.find(item => item.id === result.links?.[0]) || heroes[0];
			_status.tavern.hero = hero;
			game.log("选择英雄：" + hero.name);
			game.tavernShowToast("已选择 " + hero.name + " · " + hero.passive);
		},
		tavernUpdateInfo() {
			if (!_status.tavern) {
				return;
			}
			if (!ui.tavernHud) {
				game.tavernCreateUi();
			}
			const state = _status.tavern;
			const hero = state.hero ? state.hero.name : "未选择";
			const lock = state.shopLocked ? "（已锁定）" : "";
			ui.tavernStatus.innerHTML = "<strong>" + hero + "</strong>" + '<span class="tavern-stat">第 ' + state.round + " 回合</span>" + '<span class="tavern-stat">金币 ' + state.gold + "</span>" + '<span class="tavern-stat">酒馆 ' + state.tier + "级</span>" + '<span class="tavern-stat">生命 ' + state.heroHp + " " + lock + "</span>";
		},
		tavernStartRound() {
			const state = _status.tavern;
			state.round++;
			game.tavernSetPhase("招募阶段");
			state.gold = Math.min(10, state.round + 2 + (state.hero?.gold || 0));
			state.freeRefresh = Boolean(state.hero?.freeRefresh);
			for (const minion of game.me.tavernBoard) {
				if (minion && minion.isIn()) {
					minion.hp = minion.maxHp;
					minion.update();
				}
			}
			game.tavernRefreshBoardStats(game.me, true);
			if (state.shopLocked) {
				state.shopLocked = false;
			} else {
				game.tavernRefreshShop();
			}
			game.tavernUpdateInfo();
			game.tavernShowToast("第 " + state.round + " 回合开始");
		},
		tavernRefreshShop() {
			const state = _status.tavern;
			state.shop = game.tavernMinionPool
				.filter(minion => minion.tier <= state.tier)
				.randomGets(3)
				.map(minion => ({ ...minion }));
			state.shopLocked = false;
		},
		tavernGetFreeSlot(leader) {
			const used = leader.tavernBoard.map(minion => minion.tavernSlot);
			for (let slot = 0; slot < 5; slot++) {
				if (!used.includes(slot)) {
					return slot;
				}
			}
			return leader.tavernBoard.length;
		},
		tavernGetRaceBonuses(leader) {
			const counts = {};
			const bonus = { attack: 0, hp: 0 };
			for (const minion of leader.tavernBoard.filter(Boolean)) {
				counts[minion.tavernRace] = (counts[minion.tavernRace] || 0) + 1;
			}
			for (const race of Object.keys(counts)) {
				const thresholds = game.tavernRaceThresholds[race] || [];
				for (const threshold of thresholds) {
					if (counts[race] >= threshold.count) {
						bonus.attack += threshold.attack;
						bonus.hp += threshold.hp;
					}
				}
			}
			return bonus;
		},
		tavernRefreshBoardStats(leader, resetHp = false) {
			const bonus = game.tavernGetRaceBonuses(leader);
			for (const minion of leader.tavernBoard.filter(Boolean)) {
				const equipment = (minion.tavernEquipment || []).reduce((total, item) => ({ attack: total.attack + item.attack, hp: total.hp + item.hp }), { attack: 0, hp: 0 });
				const oldMaxHp = minion.maxHp || minion.tavernBaseHp;
				minion.tavernAttack = minion.tavernBaseAttack + bonus.attack + equipment.attack;
				minion.maxHp = minion.tavernBaseHp + bonus.hp + equipment.hp;
				if (resetHp) {
					minion.hp = minion.maxHp;
				} else {
					minion.hp = Math.min(minion.maxHp, Math.max(1, (minion.hp || oldMaxHp) + Math.max(0, minion.maxHp - oldMaxHp)));
				}
				const golden = minion.tavernGolden ? "◆" : "";
				const equipmentText = minion.tavernEquipment?.length ? "　装备" + minion.tavernEquipment.length : "";
				minion.node.name.innerHTML = golden + minion.tavernName + "【" + minion.tavernRace + "】" + equipmentText;
				minion.node.hp.innerHTML = minion.tavernAttack + "/" + Math.max(0, minion.hp);
				minion.update();
			}
		},
		tavernCreateMinion(leader, spec) {
			const slot = game.tavernGetFreeSlot(leader);
			const position = leader === game.me ? 2 + slot : 8 + slot;
			const minion = game.addFellow(position, spec.character, "zoominanim");
			game.playerMap[minion.dataset.position] = minion;
			minion.forcemin = true;
			minion.classList.add("minskin");
			minion.side = leader.side;
			minion.tavernSlot = slot;
			minion.tavernKey = spec.character;
			minion.tavernAttack = spec.attack;
			minion.tavernBaseAttack = spec.attack;
			minion.tavernBaseHp = spec.hp;
			minion.tavernName = spec.name;
			minion.tavernRace = spec.race;
			minion.tavernTier = spec.tier;
			minion.tavernGolden = false;
			minion.tavernEquipment = [];
			minion.maxHp = spec.hp;
			minion.hp = spec.hp;
			leader.tavernBoard.push(minion);
			game.tavernRefreshBoardStats(leader);
			return minion;
		},
		tavernRemoveMinion(minion) {
			const leader = minion.side === game.me.side ? game.me : game.enemy;
			leader.tavernBoard.remove(minion);
			delete game.playerMap[minion.dataset.position];
			game.players.remove(minion);
			game.dead.remove(minion);
			minion.remove();
			game.tavernRefreshBoardStats(leader);
		},
		tavernCheckTriples(leader) {
			let merged = false;
			for (const key of [...new Set(leader.tavernBoard.map(minion => minion.tavernKey))]) {
				const copies = leader.tavernBoard.filter(minion => minion.tavernKey === key && !minion.tavernGolden);
				if (copies.length < 3) {
					continue;
				}
				const golden = copies[0];
				for (const copy of copies.slice(1, 3)) {
					game.tavernRemoveMinion(copy);
				}
				golden.tavernGolden = true;
				golden.tavernName = "金色" + golden.tavernName;
				golden.tavernBaseAttack *= 2;
				golden.tavernBaseHp *= 2;
				golden.tavernTier = Math.min(4, golden.tavernTier + 1);
				game.tavernRefreshBoardStats(leader);
				game.log((leader === game.me ? "你的" : "对手的") + golden.tavernName + "三连成功！");
				if (leader === game.me) {
					game.tavernShowToast(golden.tavernName + "三连成功，获得金色随从");
				}
				merged = true;
			}
			return merged;
		},
		tavernBuy(index) {
			const state = _status.tavern;
			const spec = state.shop[index];
			if (!spec || state.gold < 3 || game.me.tavernBoard.length >= 5) {
				return false;
			}
			state.gold -= 3;
			game.tavernCreateMinion(game.me, spec);
			state.shop[index] = null;
			game.tavernCheckTriples(game.me);
			game.tavernRefreshBoardStats(game.me);
			game.tavernShowToast("招募 " + spec.name);
			return true;
		},
		tavernSell(index) {
			const minion = game.me.tavernBoard[index];
			if (!minion) {
				return false;
			}
			game.tavernRemoveMinion(minion);
			_status.tavern.gold = Math.min(10, _status.tavern.gold + 1);
			game.tavernShowToast("出售 " + minion.tavernName + "，获得 1 金");
			return true;
		},
		tavernUpgrade() {
			const state = _status.tavern;
			const cost = 4 + state.tier * 2;
			if (state.tier >= 4 || state.gold < cost) {
				return false;
			}
			state.gold -= cost;
			state.tier++;
			game.tavernRefreshShop();
			game.tavernShowToast("酒馆升级至 " + state.tier + " 级");
			return true;
		},
		async tavernChooseSell() {
			const board = game.me.tavernBoard.filter(Boolean);
			if (!board.length) {
				return false;
			}
			const dialog = ui.create.dialog("出售一个随从", "forcebutton");
			dialog.classList.add("tavern-dialog", "tavern-sell-dialog", "tavern-card-dialog");
			dialog.add([board.map((minion, index) => [String(index), game.tavernCardHtml(minion.tavernKey, minion.tavernName, minion.tavernRace + "　" + minion.tavernAttack + "/" + minion.hp, "出售 +1 金")]), "textbutton"]);
			const result = await game.me.chooseButton({ dialog, forced: true }).forResult();
			dialog.close();
			if (result.links?.[0] == null) {
				return false;
			}
			return game.tavernSell(game.me.tavernBoard.indexOf(board[Number(result.links[0])]));
		},
		async tavernChooseEquipment() {
			const state = _status.tavern;
			const board = game.me.tavernBoard.filter(Boolean);
			if (state.gold < 2 || !board.length) {
				return false;
			}
			const offers = game.tavernEquipmentPool.randomGets(3);
			const offerDialog = ui.create.dialog("选择一件装备（2金）", "forcebutton");
			offerDialog.classList.add("tavern-dialog", "tavern-equipment-dialog", "tavern-card-dialog");
			offerDialog.add([offers.map(item => [item.id, game.tavernCardHtml(item.character, item.name, item.text, "装备费用 2 金")]), "textbutton"]);
			const offerResult = await game.me.chooseButton({ dialog: offerDialog, forced: true }).forResult();
			offerDialog.close();
			const equipment = offers.find(item => item.id === offerResult.links?.[0]);
			if (!equipment) {
				return false;
			}
			const targetDialog = ui.create.dialog("选择装备目标", "forcebutton");
			targetDialog.classList.add("tavern-dialog", "tavern-equipment-target-dialog", "tavern-card-dialog");
			targetDialog.add([board.map((minion, index) => [String(index), game.tavernCardHtml(minion.tavernKey, minion.tavernName, minion.tavernAttack + "/" + minion.hp, "选择此随从")]), "textbutton"]);
			const targetResult = await game.me.chooseButton({ dialog: targetDialog, forced: true }).forResult();
			targetDialog.close();
			const target = board[Number(targetResult.links?.[0])];
			if (!target) {
				return false;
			}
			state.gold -= 2;
			target.tavernEquipment.push({ ...equipment });
			game.tavernRefreshBoardStats(game.me);
			game.log(target.tavernName + "装备了" + equipment.name);
			game.tavernShowToast(target.tavernName + "装备 " + equipment.name);
			return true;
		},
		async tavernShopPhase() {
			const state = _status.tavern;
			while (true) {
				game.tavernUpdateInfo();
				const dialog = ui.create.dialog("酒馆", "forcebutton");
				dialog.classList.add("tavern-dialog", "tavern-shop-dialog", "tavern-card-dialog");
				const boardText = game.me.tavernBoard.length ? game.me.tavernBoard.map(minion => (minion.tavernGolden ? "◆" : "") + minion.tavernName + "[" + minion.tavernRace + "] " + minion.tavernAttack + "/" + minion.maxHp).join("　") : "空场";
				dialog.add('<div class="tavern-board-summary"><b>我的阵容</b>　' + boardText + "</div>");
				const shop = state.shop.map((spec, index) => {
					if (!spec) {
						return [String(index), '<div class="tavern-shop-card tavern-disabled">已售出</div>'];
					}
					return [String(index), game.tavernCardHtml(spec.character, spec.name, spec.race + "　" + spec.attack + "/" + spec.hp, "招募 3 金")];
				});
				shop.push(["refresh", `<div class="tavern-action-card">刷新酒馆<small>${state.freeRefresh ? "免费" : "1 金"}</small></div>`]);
				shop.push(["lock", `<div class="tavern-action-card">${state.shopLocked ? "解锁" : "锁定"}酒馆</div>`]);
				shop.push(["equip", '<div class="tavern-action-card">购买装备<small>2 金</small></div>']);
				shop.push(["sell", '<div class="tavern-action-card">出售随从<small>+1 金</small></div>']);
				shop.push(["upgrade", `<div class="tavern-action-card">升级酒馆<small>${4 + state.tier * 2} 金</small></div>`]);
				shop.push(["fight", '<div class="tavern-action-card"><b>开始战斗</b></div>']);
				dialog.add([shop, "textbutton"]);
				const result = await game.me.chooseButton({ dialog, forced: true }).forResult();
				dialog.close();
				const choice = result.links?.[0];
				if (choice === "fight") {
					return;
				}
				if (choice === "refresh") {
					if (state.freeRefresh) {
						state.freeRefresh = false;
						game.tavernRefreshShop();
						game.tavernShowToast("使用免费刷新");
					} else if (state.gold > 0) {
						state.gold--;
						game.tavernRefreshShop();
						game.tavernShowToast("刷新酒馆 -1 金");
					}
				} else if (choice === "lock") {
					state.shopLocked = !state.shopLocked;
					game.tavernShowToast(state.shopLocked ? "酒馆已锁定" : "酒馆已解锁");
				} else if (choice === "equip") {
					await game.tavernChooseEquipment();
				} else if (choice === "sell") {
					await game.tavernChooseSell();
				} else if (choice === "upgrade") {
					game.tavernUpgrade();
				} else if (choice != null) {
					game.tavernBuy(Number(choice));
				}
			}
		},
		tavernPrepareEnemy() {
			const state = _status.tavern;
			for (const minion of game.enemy.tavernBoard.slice()) {
				game.tavernRemoveMinion(minion);
			}
			const count = Math.min(5, 1 + Math.floor((state.round + 1) / 2));
			const tier = Math.min(4, 1 + Math.floor(state.round / 3));
			const pool = game.tavernMinionPool.filter(minion => minion.tier <= tier);
			for (let i = 0; i < count; i++) {
				game.tavernCreateMinion(game.enemy, pool.randomGet());
			}
			game.tavernRefreshBoardStats(game.enemy, true);
		},
		tavernGetCombatAttack(minion, leader) {
			const heroBonus = leader === game.me ? _status.tavern.hero?.combatAttack || 0 : 0;
			return minion.tavernAttack + heroBonus;
		},
		async tavernBattle() {
			const state = _status.tavern;
			game.tavernSetPhase("战斗中");
			game.tavernRefreshBoardStats(game.me, true);
			game.tavernRefreshBoardStats(game.enemy, true);
			let side = Math.random() < 0.5 ? game.me.side : game.enemy.side;
			while (game.me.tavernBoard.length && game.enemy.tavernBoard.length) {
				const attackers = side === game.me.side ? game.me.tavernBoard : game.enemy.tavernBoard;
				const defenders = side === game.me.side ? game.enemy.tavernBoard : game.me.tavernBoard;
				const attacker = attackers.randomGet();
				const target = defenders.randomGet();
				target.hp -= game.tavernGetCombatAttack(attacker, side === game.me.side ? game.me : game.enemy);
				target.node.hp.innerHTML = `${target.tavernAttack}/${Math.max(0, target.hp)}`;
				target.update();
				if (target.hp <= 0) {
					game.tavernRemoveMinion(target);
				}
				side = side === game.me.side ? game.enemy.side : game.me.side;
				await game.delay(0.25);
			}
			const playerWon = game.me.tavernBoard.length > 0;
			const survivors = (playerWon ? game.me.tavernBoard : game.enemy.tavernBoard).length;
			const damage = state.round + survivors;
			state.heroHp -= playerWon ? 0 : damage;
			if (playerWon) {
				game.log("战斗胜利");
				game.tavernShowToast("战斗胜利");
			} else {
				game.log(`战斗失败，受到${damage}点伤害`);
				game.tavernShowToast("战斗失败，英雄受到 " + damage + " 点伤害");
			}
			game.tavernUpdateInfo();
			if (state.heroHp <= 0) {
				game.over(false);
			}
		},
	},
	translate: {
		tavern: "酒馆战棋",
	},
};

export default mode;
