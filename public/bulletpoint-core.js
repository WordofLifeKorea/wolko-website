/* 불렛포인트 앱 규칙 묶음 (wolko-bulletpoint 1.5.0, ad6edc2). 손으로 고치지 않는다: 앱 저장소에서 npm run build:webcore */
var BulletPointCore = (function(exports) {
	Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
	// src/shared/ids.ts
	function newId() {
		return globalThis.crypto.randomUUID();
	}
	var lastMs = 0;
	/** ISO 시각. 같은 밀리초에 두 번 불려도 항상 앞보다 뒤의 값을 돌려준다. */
	function nowIso() {
		const ms = Math.max(Date.now(), lastMs + 1);
		lastMs = ms;
		return new Date(ms).toISOString();
	}
	function newMeta() {
		const t = nowIso();
		return {
			id: newId(),
			createdAt: t,
			updatedAt: t,
			createdBy: null,
			updatedBy: null
		};
	}
	/** 수정 시각을 갱신한 사본 */
	function touch(x) {
		return {
			...x,
			updatedAt: nowIso()
		};
	}
	// src/shared/types.ts
	var ITEM_GROUPS = [
		"pre",
		"worship",
		"word",
		"announce",
		"post"
	];
	var DISPLAY_GROUPS = [
		"pre",
		"worship",
		"activity",
		"word",
		"announce",
		"post"
	];
	// src/shared/order.ts
	var GROUP_LABEL = {
		pre: "예배 전",
		worship: "찬양",
		activity: "활동",
		word: "말씀",
		announce: "광고",
		post: "예배 후"
	};
	/** 화면에 보일 묶음. 활동 표시는 말씀 묶음에 있을 때만 뜻이 있다(옛 앱이 다른 묶음으로 옮겼으면 그 묶음) */
	function effectiveGroup(item) {
		return item.group === "word" && item.section === "activity" ? "activity" : item.group;
	}
	/** 묶음을 바꾼 항목. 활동은 group 'word' + section으로 적고, 그 밖에서는 section을 뺀다 */
	function withGroup(item, g) {
		if (g === "activity") return {
			...item,
			group: "word",
			section: "activity"
		};
		const { section: _section, ...rest } = item;
		return {
			...rest,
			group: g
		};
	}
	var rank = (g) => DISPLAY_GROUPS.indexOf(g);
	/** 항목은 늘 묶음 순서(예배 전 → 예배 후)대로 놓는다. 같은 묶음 안의 순서는 유지한다. */
	function sortByGroup(items) {
		return items.map((it, i) => ({
			it,
			i
		})).sort((a, b) => rank(effectiveGroup(a.it)) - rank(effectiveGroup(b.it)) || a.i - b.i).map((x) => x.it);
	}
	/** 새 항목을 넣을 자리: 그 묶음의 맨 뒤 */
	function insertIndexForGroup(items, group) {
		let idx = 0;
		items.forEach((it, i) => {
			if (rank(effectiveGroup(it)) <= rank(group)) idx = i + 1;
		});
		return idx;
	}
	/** from 자리의 항목을 to 자리로 옮기고 묶음을 group으로 바꾼 뒤 묶음 순서로 정리한다. */
	function moveWithGroup(items, from, to, group) {
		const next = [...items];
		const [moved] = next.splice(from, 1);
		if (!moved) return items;
		next.splice(Math.max(0, Math.min(to, next.length)), 0, withGroup(moved, group));
		return sortByGroup(next);
	}
	/** 순서 목록에 보일 항목 이름 */
	function itemTitle(item, songs) {
		if (item.kind === "slides") return item.title || "슬라이드";
		const song = songs.find((s) => s.id === item.songId);
		if (!song) return "(지워진 곡)";
		return song.title.ko || song.title.en || "제목 없는 곡";
	}
	// src/shared/slides/style.ts
	var DEFAULT_TRANSITION = {
		text: "fade",
		textMs: 350,
		backgroundMs: 1e3
	};
	// src/shared/factories.ts
	/** 오늘 날짜 (현지 시각, YYYY-MM-DD) */
	function todayIso(d = /* @__PURE__ */ new Date()) {
		const p = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}
	function newSong() {
		return {
			...newMeta(),
			title: {},
			sections: [],
			defaultOrder: [],
			defaultBackground: null,
			autoTranslated: []
		};
	}
	function newSongItem(songId) {
		return {
			...newMeta(),
			kind: "song",
			group: "worship",
			songId,
			order: null,
			mainLang: null,
			showTranslation: true,
			showTitle: true,
			maxLines: 4,
			background: null,
			sectionBackgrounds: {},
			style: {}
		};
	}
	function newWorshipSlide() {
		return {
			...newMeta(),
			mode: "worship",
			lines: {
				ko: [],
				en: []
			},
			background: null,
			style: {}
		};
	}
	function newSermonSlide() {
		return {
			...newMeta(),
			mode: "sermon",
			title: "",
			points: [],
			verse: null,
			revealPoints: true,
			background: null,
			style: {}
		};
	}
	function newAnnounceSlide() {
		return {
			...newMeta(),
			mode: "announce",
			mediaId: null,
			text: "",
			background: null,
			style: {}
		};
	}
	function newFreeSlide(mode) {
		if (mode === "sermon") return newSermonSlide();
		if (mode === "announce") return newAnnounceSlide();
		return newWorshipSlide();
	}
	var ITEM_TITLES = {
		worship: "슬라이드",
		sermon: "설교",
		announce: "광고"
	};
	/** 슬라이드 하나로 시작하는 자유 슬라이드 묶음 */
	function newSlidesItem(group, mode) {
		return withGroup({
			...newMeta(),
			kind: "slides",
			group: "pre",
			title: ITEM_TITLES[mode],
			slides: [newFreeSlide(mode)],
			background: null,
			style: {}
		}, group);
	}
	function newService() {
		return {
			...newMeta(),
			name: "새 예배",
			date: todayIso(),
			lang: "ko",
			items: [],
			background: null,
			transition: { ...DEFAULT_TRANSITION }
		};
	}
	// src/shared/lyrics/labels.ts
	var HANGUL = /[가-힣㄰-㆏]/;
	var LATIN = /[A-Za-z]/;
	/** 한글이 있으면 ko, 로마자가 있으면 en, 둘 다 없으면 null */
	function detectLang(line) {
		if (HANGUL.test(line)) return "ko";
		if (LATIN.test(line)) return "en";
		return null;
	}
	var HEADER_PATTERNS = [
		[/^(?:(\d+)\s*)?절$/, "verse"],
		[/^절\s*(\d+)$/, "verse"],
		[/^후렴\s*(\d+)?$/, "chorus"],
		[/^(?:브릿지|브리지)\s*(\d+)?$/, "bridge"],
		[/^프리\s?코러스\s*(\d+)?$/, "prechorus"],
		[/^(?:태그|엔딩)\s*(\d+)?$/, "tag"],
		[/^(?:인트로|전주)\s*(\d+)?$/, "intro"],
		[/^(?:아웃트로|후주)\s*(\d+)?$/, "outro"],
		[/^파트\s*(\d+)?$/, "part"],
		[/^verse\s*(\d+)?$/i, "verse"],
		[/^(?:chorus|refrain)\s*(\d+)?$/i, "chorus"],
		[/^pre-?\s?chorus\s*(\d+)?$/i, "prechorus"],
		[/^bridge\s*(\d+)?$/i, "bridge"],
		[/^(?:tag|ending)\s*(\d+)?$/i, "tag"],
		[/^intro\s*(\d+)?$/i, "intro"],
		[/^outro\s*(\d+)?$/i, "outro"],
		[/^part\s*(\d+)?$/i, "part"]
	];
	/** 줄 전체가 섹션 머리글이면 이름을 돌려준다. 앞뒤 괄호와 끝의 콜론은 무시한다. */
	function parseHeader(line) {
		let s = line.trim();
		const wrapped = s.match(/^[[(（](.*)[\])）]$/);
		if (wrapped) s = wrapped[1].trim();
		s = s.replace(/[:：]\s*$/, "").trim();
		if (!s) return null;
		for (const [re, kind] of HEADER_PATTERNS) {
			const m = s.match(re);
			if (!m) continue;
			return m[1] ? {
				kind,
				n: Number(m[1])
			} : { kind };
		}
		return null;
	}
	var KO = {
		verse: "절",
		chorus: "후렴",
		prechorus: "프리코러스",
		bridge: "브리지",
		tag: "태그",
		intro: "인트로",
		outro: "아웃트로",
		part: "파트"
	};
	var EN = {
		verse: "Verse",
		chorus: "Chorus",
		prechorus: "Pre-Chorus",
		bridge: "Bridge",
		tag: "Tag",
		intro: "Intro",
		outro: "Outro",
		part: "Part"
	};
	function labelText(l, lang) {
		if (lang === "ko") {
			if (l.kind === "verse") return l.n ? `${l.n}절` : "절";
			return l.n ? `${KO[l.kind]} ${l.n}` : KO[l.kind];
		}
		return l.n ? `${EN[l.kind]} ${l.n}` : EN[l.kind];
	}
	function labelKey(l) {
		return `${l.kind}:${l.n ?? ""}`;
	}
	// src/shared/lyrics/parse.ts
	function emptyLines() {
		return {
			ko: [],
			en: []
		};
	}
	function hasLines(l) {
		return l.ko.length > 0 || l.en.length > 0;
	}
	/**
	* 붙여 넣은 가사를 섹션으로 나눈다.
	* - 빈 줄은 섹션 구분 (머리글 바로 뒤의 빈 줄은 무시)
	* - 머리글 줄(1절, 후렴, Chorus …)은 새 섹션을 시작
	* - 줄마다 글자 종류로 언어를 나눈다. 글자 종류가 없는 줄은 앞 줄의 언어를 따른다.
	*/
	function parseLyrics(text) {
		const rows = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());
		const out = [];
		let cur = null;
		let lastLang = "ko";
		const close = () => {
			if (!cur) return;
			if (hasLines(cur.lines)) out.push({
				label: cur.label,
				bare: false,
				lines: cur.lines
			});
			else if (cur.label) out.push({
				label: cur.label,
				bare: true,
				lines: emptyLines()
			});
			cur = null;
		};
		for (const row of rows) {
			if (!row) {
				if (cur && hasLines(cur.lines)) close();
				continue;
			}
			const header = parseHeader(row);
			if (header) {
				close();
				cur = {
					label: header,
					lines: emptyLines()
				};
				continue;
			}
			if (!cur) cur = {
				label: null,
				lines: emptyLines()
			};
			const lang = detectLang(row) ?? lastLang;
			lastLang = lang;
			cur.lines[lang].push(row);
		}
		close();
		return out;
	}
	function contentKey$1(l) {
		const norm = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
		return JSON.stringify([l.ko.map(norm), l.en.map(norm)]);
	}
	/**
	* 해석한 섹션을 곡의 섹션과 순서로 바꾼다.
	* - 내용이 같은 섹션은 한 번만 저장하고 순서에서 반복한다.
	* - 본문 없는 머리글은 가장 가까운 앞의 같은 이름 섹션을 반복한다.
	* - 이름 없는 섹션: 두 번 이상 나오면 후렴, 나머지는 나온 순서대로 1절, 2절…
	*/
	function toSongSections(parsed) {
		const sections = [];
		const order = [];
		const byContent = /* @__PURE__ */ new Map();
		const byLabel = /* @__PURE__ */ new Map();
		for (const p of parsed) {
			if (p.bare) {
				const id = p.label ? byLabel.get(labelKey(p.label)) : void 0;
				if (id) order.push(id);
				continue;
			}
			const key = contentKey$1(p.lines);
			const existing = byContent.get(key);
			if (existing) {
				order.push(existing);
				continue;
			}
			const id = newId();
			sections.push({
				id,
				label: p.label ?? { kind: "part" },
				lines: p.lines,
				auto: !p.label
			});
			byContent.set(key, id);
			if (p.label) byLabel.set(labelKey(p.label), id);
			order.push(id);
		}
		const counts = /* @__PURE__ */ new Map();
		for (const id of order) counts.set(id, (counts.get(id) ?? 0) + 1);
		const repeated = sections.filter((s) => s.auto && (counts.get(s.id) ?? 0) >= 2);
		let verseN = 0;
		let chorusN = 0;
		for (const s of sections) {
			if (!s.auto) continue;
			if ((counts.get(s.id) ?? 0) >= 2) s.label = repeated.length > 1 ? {
				kind: "chorus",
				n: ++chorusN
			} : { kind: "chorus" };
			else s.label = {
				kind: "verse",
				n: ++verseN
			};
		}
		return {
			sections: sections.map(({ auto: _auto, ...s }) => s),
			order
		};
	}
	// src/shared/lyrics/text.ts
	/**
	* 곡을 편집용 글로 바꾼다. 섹션마다 머리글(1절, 후렴 …)과 한국어·영어 줄을 쓰고,
	* 같은 섹션이 다시 나오면 머리글만 쓴다(본문 없는 머리글 = 반복). parseLyrics로 되돌릴 수 있다.
	*/
	function songToText(sections, order) {
		const seen = /* @__PURE__ */ new Set();
		const blocks = [];
		for (const id of order) {
			const s = sections.find((x) => x.id === id);
			if (!s) continue;
			const header = labelText(s.label, "ko");
			if (seen.has(id)) {
				blocks.push(header);
				continue;
			}
			seen.add(id);
			blocks.push([
				header,
				...s.lines.ko,
				...s.lines.en
			].join("\n"));
		}
		return blocks.join("\n\n");
	}
	var contentKey = (s) => JSON.stringify([s.lines.ko, s.lines.en]);
	/**
	* 다시 해석한 섹션에 옛 섹션의 id를 이어 붙인다(이름이 같으면, 아니면 내용이 같으면).
	* 그래야 예배 순서마다 정해 둔 배치와 섹션별 배경이 편집 뒤에도 남는다.
	*/
	function reconcileSections(old, next) {
		const used = /* @__PURE__ */ new Set();
		const map = /* @__PURE__ */ new Map();
		for (const s of next.sections) {
			const match = old.find((o) => !used.has(o.id) && labelKey(o.label) === labelKey(s.label)) ?? old.find((o) => !used.has(o.id) && contentKey(o) === contentKey(s));
			if (match) {
				used.add(match.id);
				map.set(s.id, match.id);
			} else map.set(s.id, s.id);
		}
		return {
			sections: next.sections.map((s) => ({
				...s,
				id: map.get(s.id)
			})),
			order: next.order.map((id) => map.get(id) ?? id)
		};
	}
	// src/shared/songSearch.ts
	var CHOSEONG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
	var DATE = /^\d{4}-\d{2}-\d{2}$/;
	/** 소문자로, 글자·숫자만 남긴다(띄어쓰기·문장부호 제거). NAS에서 온 글자 모양 차이도 맞춘다(NFC) */
	function normalizeText(s) {
		return s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
	}
	/** 한글 음절의 초성만 이어 붙인다. 한글 음절이 아닌 글자는 뺀다 */
	function choseongOf(s) {
		let out = "";
		for (const ch of s.normalize("NFC")) {
			const code = ch.charCodeAt(0) - 44032;
			if (code >= 0 && code < 11172) out += CHOSEONG[Math.floor(code / 588)];
		}
		return out;
	}
	/** 맥 두벌식 입력은 ㄱ+ㅅ을 ㄳ처럼 겹자음으로 만든다. 찾을 때는 두 초성으로 푼다 */
	var COMPOUND = {
		ㄳ: "ㄱㅅ",
		ㄵ: "ㄴㅈ",
		ㄶ: "ㄴㅎ",
		ㄺ: "ㄹㄱ",
		ㄻ: "ㄹㅁ",
		ㄼ: "ㄹㅂ",
		ㄽ: "ㄹㅅ",
		ㄾ: "ㄹㅌ",
		ㄿ: "ㄹㅍ",
		ㅀ: "ㄹㅎ",
		ㅄ: "ㅂㅅ"
	};
	var choseongQuery = (q) => [...q.normalize("NFC").replace(/\s+/g, "")].map((ch) => COMPOUND[ch] ?? ch).join("");
	/** 띄어쓰기를 빼면 모두 초성(ㄱ…ㅎ, 겹자음 포함)이고 비어 있지 않다 */
	function isChoseongQuery(q) {
		const t = choseongQuery(q);
		return t.length > 0 && [...t].every((ch) => CHOSEONG.includes(ch));
	}
	var partsOf = (song) => [
		song.title.ko ?? "",
		song.title.en ?? "",
		...song.sections.flatMap((x) => [...x.lines.ko, ...x.lines.en])
	];
	/** 제목(한·영)과 가사에서 찾는다. 초성만으로 된 말이면 초성에서 찾는다. 빈 말이면 모두 맞음 */
	function songMatches(song, query) {
		if (!query.trim()) return true;
		if (isChoseongQuery(query)) {
			const q = choseongQuery(query);
			return partsOf(song).some((p) => choseongOf(p).includes(q));
		}
		const q = normalizeText(query);
		if (!q) return true;
		return partsOf(song).some((p) => normalizeText(p).includes(q));
	}
	/** 곡마다 마지막으로 쓴 예배(날짜가 YYYY-MM-DD인 예배 순서 가운데 날짜가 가장 늦은 것) */
	function lastUsedBySong(lib) {
		const out = /* @__PURE__ */ new Map();
		for (const s of lib.services) {
			if (!DATE.test(s.date)) continue;
			for (const it of s.items) {
				if (it.kind !== "song") continue;
				const have = out.get(it.songId);
				if (!have || s.date > have.date) out.set(it.songId, {
					date: s.date,
					serviceName: s.name
				});
			}
		}
		return out;
	}
	/** '2026-12-01', '주일 예배' → '12/1 주일 예배' */
	function lastUsedLabel(u) {
		const [, m, d] = u.date.split("-");
		return `${Number(m)}/${Number(d)} ${u.serviceName}`;
	}
	var titleOf = (s) => s.title.ko || s.title.en || "";
	var byTitle = (a, b) => titleOf(a).localeCompare(titleOf(b), "ko");
	/** 숨기지 않고 쓴 적 있는 곡을 마지막으로 쓴 날짜가 늦은 순으로 limit곡 */
	function recentSongs(songs, used, limit = 10) {
		return songs.filter((s) => !s.hidden && used.has(s.id)).sort((a, b) => used.get(b.id).date.localeCompare(used.get(a.id).date) || byTitle(a, b)).slice(0, limit);
	}
	/** 같은 제목을 가리는 열쇠: 한국어 제목, 없으면 영어 제목을 normalizeText. 제목이 없으면 '' */
	function titleKey(song) {
		return normalizeText(titleOf(song));
	}
	/** 숨기지 않은 곡 가운데 같은 제목(빈 제목 제외)이 둘 이상인 묶음: 열쇠 → 곡 id들 */
	function duplicateGroups(songs) {
		const groups = /* @__PURE__ */ new Map();
		for (const s of songs) {
			if (s.hidden) continue;
			const k = titleKey(s);
			if (!k) continue;
			groups.set(k, [...groups.get(k) ?? [], s.id]);
		}
		for (const [k, ids] of groups) if (ids.length < 2) groups.delete(k);
		return groups;
	}
	/** 쓴 곡 먼저(마지막으로 쓴 날짜가 늦은 순), 나머지는 가나다순 */
	function sortForList(songs, used) {
		const usedSongs = songs.filter((s) => used.has(s.id)).sort((a, b) => used.get(b.id).date.localeCompare(used.get(a.id).date) || byTitle(a, b));
		const rest = songs.filter((s) => !used.has(s.id)).sort(byTitle);
		return [...usedSongs, ...rest];
	}
	// src/shared/sync/merge.ts
	/** local이 더 나중일 때만 'local' (같은 시각이면 서버 쪽) */
	function pickNewer(theirs, local) {
		return local.updatedAt > theirs.updatedAt ? "local" : "theirs";
	}
	var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	/** 예배 순서 자체의 칸 (항목과 메타 칸 말고) */
	var FIELDS = [
		"name",
		"date",
		"lang",
		"background",
		"transition"
	];
	/** a와 b에 함께 있는 id들의 상대 순서가 같은가 */
	function sameRelativeOrder(a, b) {
		const inB = new Set(b);
		const inA = new Set(a);
		return same(a.filter((id) => inB.has(id)), b.filter((id) => inA.has(id)));
	}
	function mergeService(base, theirs, local) {
		let droppedTheirs = false;
		let droppedLocal = false;
		const serviceWinner = pickNewer(theirs, local);
		const lose = (winner) => {
			if (winner === "theirs") droppedLocal = true;
			else droppedTheirs = true;
		};
		const merged = { ...theirs };
		const takeLocal = (f) => {
			merged[f] = local[f];
		};
		for (const f of FIELDS) {
			const t = !same(theirs[f], base[f]);
			const l = !same(local[f], base[f]);
			if (l && !t) takeLocal(f);
			else if (l && t && !same(local[f], theirs[f])) {
				if (serviceWinner === "local") takeLocal(f);
				lose(serviceWinner);
			}
		}
		const baseMap = new Map(base.items.map((i) => [i.id, i]));
		const theirsMap = new Map(theirs.items.map((i) => [i.id, i]));
		const localMap = new Map(local.items.map((i) => [i.id, i]));
		const kept = /* @__PURE__ */ new Map();
		for (const id of /* @__PURE__ */ new Set([
			...theirsMap.keys(),
			...localMap.keys(),
			...baseMap.keys()
		])) {
			const b = baseMap.get(id);
			const t = theirsMap.get(id);
			const l = localMap.get(id);
			if (!b) {
				if (t && l) kept.set(id, pickNewer(t, l) === "local" ? l : t);
				else kept.set(id, t ?? l);
				continue;
			}
			const tChanged = !!t && !same(t, b);
			const lChanged = !!l && !same(l, b);
			if (t && l) {
				if (!lChanged || same(t, l)) kept.set(id, t);
				else if (!tChanged) kept.set(id, l);
				else {
					const w = pickNewer(t, l);
					kept.set(id, w === "local" ? l : t);
					lose(w);
				}
			} else if (l && !t) {
				if (lChanged) {
					kept.set(id, l);
					droppedTheirs = true;
				}
			} else if (t && !l) {
				if (tChanged) {
					kept.set(id, t);
					droppedLocal = true;
				}
			}
		}
		const baseIds = base.items.map((i) => i.id);
		const theirsIds = theirs.items.map((i) => i.id);
		const localIds = local.items.map((i) => i.id);
		const tReordered = !sameRelativeOrder(baseIds, theirsIds);
		const [mainIds, otherIds] = (!sameRelativeOrder(baseIds, localIds) && (!tReordered || serviceWinner === "local") ? "local" : "theirs") === "local" ? [localIds, theirsIds] : [theirsIds, localIds];
		const order = mainIds.filter((id) => kept.has(id));
		otherIds.forEach((id, i) => {
			if (!kept.has(id) || order.includes(id)) return;
			let at = 0;
			for (let j = i - 1; j >= 0; j--) {
				const k = order.indexOf(otherIds[j]);
				if (k >= 0) {
					at = k + 1;
					break;
				}
			}
			order.splice(at, 0, id);
		});
		merged.items = order.map((id) => kept.get(id));
		return {
			merged,
			droppedTheirs,
			droppedLocal
		};
	}
	exports.DISPLAY_GROUPS = DISPLAY_GROUPS;
	exports.GROUP_LABEL = GROUP_LABEL;
	exports.ITEM_GROUPS = ITEM_GROUPS;
	exports.choseongOf = choseongOf;
	exports.duplicateGroups = duplicateGroups;
	exports.effectiveGroup = effectiveGroup;
	exports.insertIndexForGroup = insertIndexForGroup;
	exports.isChoseongQuery = isChoseongQuery;
	exports.itemTitle = itemTitle;
	exports.labelText = labelText;
	exports.lastUsedBySong = lastUsedBySong;
	exports.lastUsedLabel = lastUsedLabel;
	exports.mergeService = mergeService;
	exports.moveWithGroup = moveWithGroup;
	exports.newAnnounceSlide = newAnnounceSlide;
	exports.newFreeSlide = newFreeSlide;
	exports.newId = newId;
	exports.newMeta = newMeta;
	exports.newSermonSlide = newSermonSlide;
	exports.newService = newService;
	exports.newSlidesItem = newSlidesItem;
	exports.newSong = newSong;
	exports.newSongItem = newSongItem;
	exports.newWorshipSlide = newWorshipSlide;
	exports.normalizeText = normalizeText;
	exports.nowIso = nowIso;
	exports.parseLyrics = parseLyrics;
	exports.pickNewer = pickNewer;
	exports.recentSongs = recentSongs;
	exports.reconcileSections = reconcileSections;
	exports.songMatches = songMatches;
	exports.songToText = songToText;
	exports.sortByGroup = sortByGroup;
	exports.sortForList = sortForList;
	exports.toSongSections = toSongSections;
	exports.todayIso = todayIso;
	exports.touch = touch;
	exports.withGroup = withGroup;
	return exports;
})({});
