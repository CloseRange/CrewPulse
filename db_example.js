const { createClient } = require('@supabase/supabase-js');

let client;

function getClient() {
	if (!client) {
		const url = process.env.SUPABASE_URL;
		const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
		if (!url || !key) {
			throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.');
		}
		client = createClient(url, key, {
			auth: { persistSession: false, autoRefreshToken: false }
		});
	}
	return client;
}

async function getUsers() {
	const { data } = await getClient().from('user').select('*').throwOnError();
	return data;
}

async function getUser(id) {
	const { data } = await getClient().from('user').select('*').eq('id', id).maybeSingle().throwOnError();
	return data;
}

async function createUser(fields) {
	const { data } = await getClient().from('user').insert(fields).select().single().throwOnError();
	return data;
}
async function userAddCard(userID, cardID, count = 1) {
	if (userID == null || cardID == null || String(userID).trim() === '' || String(cardID).trim() === '') {
		throw new Error('User ID and card ID are required.');
	}
	if (!Number.isInteger(count) || count < 1 || count > 2147483647) {
		throw new Error('Count must be a positive integer.');
	}
	const { data } = await getClient().rpc('user_add_card', {
		p_user_id: String(userID), p_card_id: String(cardID), p_count: count
	}).single().throwOnError();
	return data;
}
async function userAddCardStyle(userID, cardID, styleName) {
	if (userID == null || cardID == null || String(userID).trim() === '' || String(cardID).trim() === '' || String(styleName).trim() === '') {
		throw new Error('User ID, card ID, and style name are required.');
	}
	const fields = {
		id: String(userID),
		card_id: String(cardID),
		variant_name: String(styleName)
	};
	const { data } = await getClient().from('user_variants').insert(fields).select().single().throwOnError();
	return data;
}
async function userGetAllCards(userID) {
	const { data } = await getClient().from('user_cards').select('card_id,count,mastery_level,mastery_exp').eq('id', String(userID)).throwOnError();
	return data;
}
function validateBattleMastery(userID, cardIDs, xp, levelProgress) {
	if (userID == null || String(userID).trim() === '') {
		throw new TypeError('User ID is required.');
	}
	if (!Array.isArray(cardIDs) || cardIDs.some(id => !Number.isSafeInteger(id) || id < 1) ||
		new Set(cardIDs).size !== cardIDs.length ||
		!Number.isSafeInteger(xp) || xp < 0 || xp > 2147483647 ||
		!Array.isArray(levelProgress) || levelProgress.length !== 4 ||
		levelProgress.some(value => !Number.isSafeInteger(value) || value <= 0 || value > 2147483647)) {
		throw new TypeError('Invalid battle mastery award.');
	}
}
async function awardBattleMastery(userID, cardIDs, xp, levelProgress) {
	validateBattleMastery(userID, cardIDs, xp, levelProgress);
	const { data } = await getClient().rpc('award_battle_mastery', {
		p_user_id: String(userID),
		p_card_ids: cardIDs.map(String),
		p_xp: xp,
		p_level_progress: levelProgress
	}).throwOnError();
	return data;
}
async function userGetAllVariants(userID) {
	const { data } = await getClient().from('user_variants').select('card_id,variant_name').eq('id', String(userID)).throwOnError();
	return data;
}

async function userGetEventCurrencies(userID) {
	const { data } = await getClient().from('event_currency').select('event,value').eq('user_id', String(userID)).throwOnError();
	return data;
}

async function updateUser(id, fields) {
	if (!fields || typeof fields !== 'object' || Array.isArray(fields)
		|| Object.hasOwn(fields, 'coins') || Object.hasOwn(fields, 'gems')) {
		throw new TypeError('Currency balances must be changed through atomic currency functions.');
	}
	const { data } = await getClient().from('user').update(fields).eq('id', id).select().single().throwOnError();
	return data;
}

async function adjustCurrency(userID, currency, amount, credit) {
	if (userID == null || !String(userID).trim() || !['coins', 'gems'].includes(currency)
		|| !Number.isInteger(amount) || amount < 0 || amount > 2147483647 || typeof credit !== 'boolean') {
		throw new TypeError('Invalid currency adjustment.');
	}
	const { data } = await getClient().rpc('adjust_currency', {
		p_user_id: String(userID), p_currency: currency, p_amount: amount, p_credit: credit
	}).throwOnError();
	return data;
}

async function creditCurrency(userID, currency, amount) {
	return adjustCurrency(userID, currency, amount, true);
}

async function debitCurrency(userID, currency, amount) {
	return adjustCurrency(userID, currency, amount, false);
}

async function purchaseCard(userID, cardID, cost) {
	if (userID == null || !String(userID).trim() || cardID == null
		|| !/^[1-9][0-9]*$/.test(String(cardID))
		|| !Number.isInteger(cost) || cost < 0 || cost > 2147483647) {
		throw new TypeError('Invalid card purchase.');
	}
	const { data } = await getClient().rpc('purchase_card', {
		p_user_id: String(userID), p_card_id: String(cardID), p_cost: cost
	}).throwOnError();
	return data;
}

async function purchaseShopSkin(userID, itemID, cardID, skin, currency = 'gems') {
	if (userID == null || !String(userID).trim() || itemID == null || !String(itemID).trim()
		|| cardID == null || !/^[1-9][0-9]*$/.test(String(cardID))
		|| typeof skin !== 'string' || !skin.trim() || (currency !== 'gems' && currency !== 'event')) {
		throw new TypeError('Invalid skin purchase.');
	}
	const { data } = await getClient().rpc('purchase_shop_skin', {
		p_user_id: String(userID), p_item_id: String(itemID),
		p_card_id: String(cardID), p_skin: skin, p_currency: currency
	}).throwOnError();
	return data;
}
async function purchaseSkinPack(userID, packId) {
	if (userID == null || !String(userID).trim() || packId == null || !String(packId).trim()) {
		throw new TypeError('Invalid skin pack purchase.');
	}
	const { data } = await getClient().rpc('purchase_skin_pack', {
		p_user_id: String(userID), p_skin_pack_id: String(packId)
	}).throwOnError();
	return data;
}

async function reserveSteamPurchase(orderId, steamId, requestId, appId, pack) {
	const { data } = await getClient().rpc('steam_reserve_purchase', {
		p_order_id: orderId, p_steam_id: steamId, p_request_id: requestId, p_app_id: appId,
		p_pack_id: pack.id, p_item_id: pack.itemId, p_gems: pack.gems, p_price: pack.price
	}).throwOnError();
	return data;
}
async function recordSteamPurchase(orderId, steamId, transId, status) {
	const { data } = await getClient().rpc('steam_record_purchase', {
		p_order_id: orderId, p_steam_id: steamId, p_trans_id: transId, p_steam_status: status
	}).throwOnError();
	return data;
}
async function creditSteamPurchase(orderId, steamId, transId) {
	const { data } = await getClient().rpc('steam_credit_purchase', {
		p_order_id: orderId, p_steam_id: steamId, p_trans_id: transId
	}).throwOnError();
	return data;
}
async function listSteamPurchases(steamId, limit = 50) {
	let query = getClient().from('steam_purchases').select('*')
		.in('status', ['reserved', 'pending']).order('updated_at').limit(limit);
	if (steamId != null) query = query.eq('steam_id', steamId);
	const { data } = await query.throwOnError();
	return data;
}
async function getSteamPurchaseByRequest(steamId, requestId) {
	const { data } = await getClient().from('steam_purchases').select('*')
		.eq('steam_id', steamId).eq('request_id', requestId).maybeSingle().throwOnError();
	return data;
}
async function touchSteamPurchase(orderId) {
	await getClient().rpc('steam_touch_purchase', { p_order_id: orderId }).throwOnError();
}

async function shopGetCategories() {
	const { data } = await getClient().from('shop_category').select('*').order('name').throwOnError();
	return data;
}
async function shopCreateCategory(fields) {
	const { data } = await getClient().from('shop_category').insert(fields).select().single().throwOnError();
	return data;
}
async function shopUpdateCategory(id, fields) {
	const { data } = await getClient().from('shop_category').update(fields).eq('id', id).select().maybeSingle().throwOnError();
	return data;
}
async function shopGetItems() {
	const { data } = await getClient().from('shop_item').select('*').order('card_id').order('skin_name').throwOnError();
	return data;
}
async function shopGetItem(id) {
	const { data } = await getClient().from('shop_item').select('*').eq('id', id).maybeSingle().throwOnError();
	return data;
}
async function shopCreateItem(fields) {
	const { data } = await getClient().from('shop_item').insert(fields).select().single().throwOnError();
	return data;
}
async function shopUpdateItem(id, fields) {
	const { data } = await getClient().from('shop_item').update(fields).eq('id', id).select().maybeSingle().throwOnError();
	return data;
}
async function shopDeleteItems(id, cardId, skin, expected) {
	const { data } = await getClient().rpc('shop_delete_items', {
		p_item_id: id, p_card_id: cardId, p_skin: skin, p_expected: expected
	}).throwOnError();
	return data;
}
async function shopDeletionSnapshot(id, cardId, skin) {
	const client = getClient();
	const items = [];
	for (let offset = 0; ; offset += 500) {
		let query = client.from('shop_item').select('id');
		query = id == null ? query.eq('card_id', cardId).eq('skin_name', skin) : query.eq('id', id);
		const { data } = await query.order('id').range(offset, offset + 499).throwOnError();
		items.push(...data);
		if (data.length < 500) break;
	}
	const snapshot = [];
	for (const item of items) {
		const packs = [];
		for (let offset = 0; ; offset += 500) {
			const { data } = await client.from('skin_pack_item').select('skin_pack_id')
				.eq('shop_item_id', item.id).order('skin_pack_id').range(offset, offset + 499).throwOnError();
			packs.push(...data.map(link => String(link.skin_pack_id)));
			if (data.length < 500) break;
		}
		snapshot.push({ id: String(item.id), packs: packs.sort() });
	}
	return snapshot.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
async function renameSkin(cardID, from, to) {
	await getClient().from('shop_item').update({ skin_name: to }).eq('card_id', cardID).eq('skin_name', from).throwOnError();
	await getClient().from('user_variants').update({ variant_name: to }).eq('card_id', String(cardID)).eq('variant_name', from).throwOnError();
}
async function shopGetSkinPacks() {
	const { data } = await getClient().from('skin_pack').select('*').order('id').throwOnError();
	return data;
}
async function shopCreateSkinPack(fields) {
	const { data } = await getClient().from('skin_pack').insert(fields).select().single().throwOnError();
	return data;
}
async function shopUpdateSkinPack(id, fields) {
	const { data } = await getClient().from('skin_pack').update(fields).eq('id', id).select().maybeSingle().throwOnError();
	return data;
}
async function shopGetSkinPackItems() {
	const { data } = await getClient().from('skin_pack_item').select('skin_pack_id,shop_item_id').throwOnError();
	return data;
}
async function shopAddSkinPackItem(packId, itemId) {
	const { data } = await getClient().from('skin_pack_item')
		.insert({ skin_pack_id: packId, shop_item_id: itemId }).select().single().throwOnError();
	return data;
}
async function shopRemoveSkinPackItem(packId, itemId) {
	const { data } = await getClient().from('skin_pack_item').delete()
		.eq('skin_pack_id', packId).eq('shop_item_id', itemId).select().maybeSingle().throwOnError();
	return data;
}

async function shopGetEvents() {
	const { data } = await getClient().from('event').select('*').order('name').throwOnError();
	return data;
}
async function shopCreateEvent(fields) {
	const { data } = await getClient().from('event').insert(fields).select().single().throwOnError();
	return data;
}
async function shopUpdateEvent(id, fields) {
	const { data } = await getClient().from('event').update(fields).eq('id', id).select().maybeSingle().throwOnError();
	return data;
}

async function shopReorderEvents(order) {
	await getClient().rpc('shop_reorder_events', { p_order: order }).throwOnError();
}

module.exports = { getClient, renameSkin, shopReorderEvents, shopGetEvents, shopCreateEvent, shopUpdateEvent, shopGetCategories, shopCreateCategory, shopUpdateCategory, shopGetItems, shopGetItem, shopCreateItem, shopUpdateItem, shopDeleteItems, shopDeletionSnapshot, shopGetSkinPacks, shopCreateSkinPack, shopUpdateSkinPack, shopGetSkinPackItems, shopAddSkinPackItem, shopRemoveSkinPackItem, getUsers, getUser, createUser, updateUser, creditCurrency, debitCurrency, purchaseCard, purchaseShopSkin, purchaseSkinPack, reserveSteamPurchase, recordSteamPurchase, creditSteamPurchase, listSteamPurchases, getSteamPurchaseByRequest, touchSteamPurchase, userAddCard, userAddCardStyle, userGetAllCards, userGetAllVariants, userGetEventCurrencies, awardBattleMastery };
