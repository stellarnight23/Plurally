import { Client, Events, StickerFormatType, type Sticker, type Webhook } from "discord.js";
import type { Collection, Db } from "mongodb";
import { gif as renderLottieGif, parse as parseLottie } from "lottie.js";
import { connectToMongoDB } from "./mongodb";

type ProxyMember = {
    username: string;
    displayname: string;
    avatarUrl?: string;
    proxytag1?: string;
    proxytag2?: string;
    autoproxy?: boolean;
};

export type SourceEmoji = {
    id: string;
    name: string;
    animated: boolean;
};

export type StoredEmojiMirror = {
    sourceEmojiId: string;
    appEmojiId: string;
    appEmojiName: string;
    animated: boolean;
};

type EmojiMirror = {
    appEmojiId: string;
    appEmojiName: string;
    animated: boolean;
};

type StickerAttachment = {
    attachment: Buffer;
    name: string;
};

const PROXY_CACHE_TTL_MS = 30_000;
const MAX_PROXY_CACHE_ENTRIES = 500;
const MAX_PROXY_WEBHOOKS = 500;
const MAX_STICKER_SOURCE_BYTES = 512 * 1024;
const MAX_STICKER_MESSAGE_BYTES = 8 * 1024 * 1024;
const MAX_RENDERED_STICKER_BYTES = 8 * 1024 * 1024;
const MAX_LOTTIE_DURATION_SECONDS = 5;
const MAX_LOTTIE_FRAMES = 300;
const proxyCache = new Map<string, { members: ProxyMember[]; expiresAt: number }>();
const proxyLoads = new Map<string, Promise<ProxyMember[]>>();
const PROXY_WEBHOOK_NAME = "Plurally Proxy";
const proxyWebhooks = new Map<string, Promise<Webhook>>();
const emojiMirrorLoads = new Map<string, Promise<EmojiMirror>>();
const stickerAttachmentLoads = new Map<string, Promise<StickerAttachment>>();

const emojiMarkup = /<(?<animated>a?):(?<name>[A-Za-z0-9_]+):(?<id>\d+)>/g;

function replaceMirroredEmojis(
    content: string,
    mirrors: Map<string, EmojiMirror>
) {
    return content.replace(emojiMarkup, (original, _animated, _name, sourceId) => {
        const mirror = mirrors.get(sourceId);
        if (!mirror) return original;

        const animationMarker = mirror.animated ? "a" : "";
        return `<${animationMarker}:${mirror.appEmojiName}:${mirror.appEmojiId}>`;
    });
}

export async function createEmojiMirror(client: Client, source: SourceEmoji) {
    if (!/^\d+$/.test(source.id)) {
        throw new Error("Invalid source emoji ID");
    }

    const extension = source.animated ? "gif" : "png";
    const response = await fetch(
        `https://cdn.discordapp.com/emojis/${source.id}.${extension}?size=128`
    );

    if (!response.ok) {
        throw new Error(`Could not fetch source emoji: ${response.status}`);
    }

    const image = Buffer.from(await response.arrayBuffer());
    if (image.byteLength > 256 * 1024) {
        throw new Error("Emoji image exceeds Discord's 256 KiB upload limit");
    }

    const application = await client.application?.fetch();
    if (!application) {
        throw new Error("Failed to fetch application info");
    }

    return application.emojis.create({
        name: `mirror_${source.id.slice(-12)}`,
        attachment: image
    });
}

async function getOrCreateEmojiMirror(
    client: Client,
    source: SourceEmoji,
    mirrorCollection: Collection<StoredEmojiMirror>,
    mirrors: Map<string, EmojiMirror>
): Promise<EmojiMirror> {
    const cached = mirrors.get(source.id);
    if (cached) return cached;

    const existingLoad = emojiMirrorLoads.get(source.id);
    if (existingLoad) return existingLoad;

    const pending = (async () => {
        const stored = await mirrorCollection.findOne<StoredEmojiMirror>({
            sourceEmojiId: source.id
        });
        if (stored) {
            const mirror = {
                appEmojiId: stored.appEmojiId,
                appEmojiName: stored.appEmojiName,
                animated: stored.animated
            };
            mirrors.set(source.id, mirror);
            return mirror;
        }

        const created = await createEmojiMirror(client, source);
        const record: StoredEmojiMirror = {
            sourceEmojiId: source.id,
            appEmojiId: created.id,
            appEmojiName: created.name,
            animated: created.animated
        };
        await mirrorCollection.insertOne(record);

        const mirror = {
            appEmojiId: record.appEmojiId,
            appEmojiName: record.appEmojiName,
            animated: record.animated
        };
        mirrors.set(source.id, mirror);
        return mirror;
    })();

    emojiMirrorLoads.set(source.id, pending);
    try {
        return await pending;
    } finally {
        if (emojiMirrorLoads.get(source.id) === pending) {
            emojiMirrorLoads.delete(source.id);
        }
    }
}

async function mirrorMessageEmojis(
    content: string,
    client: Client,
    mirrorCollection: Collection<StoredEmojiMirror>,
    mirrors: Map<string, EmojiMirror>
): Promise<string> {
    const sources = new Map<string, SourceEmoji>();
    for (const match of content.matchAll(emojiMarkup)) {
        const [, animatedMarker, name, id] = match;
        if (!sources.has(id)) {
            sources.set(id, {
                id,
                name,
                animated: animatedMarker === "a"
            });
        }
    }

    for (const source of sources.values()) {
        await getOrCreateEmojiMirror(client, source, mirrorCollection, mirrors);
    }

    return replaceMirroredEmojis(content, mirrors);
}

async function createStickerAttachment(sticker: Sticker): Promise<StickerAttachment> {
    const url = new URL(sticker.url);
    if (
        url.protocol !== "https:" ||
        !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)
    ) {
        throw new Error(`Unexpected sticker URL host: ${url.hostname}`);
    }

    const response = await fetch(url, { redirect: "error" });
    if (!response.ok) {
        throw new Error(`Could not fetch sticker ${sticker.id}: ${response.status}`);
    }

    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_STICKER_SOURCE_BYTES) {
        throw new Error(`Sticker ${sticker.id} exceeds the source file size limit`);
    }

    const sourceBytes = Buffer.from(await response.arrayBuffer());
    if (sourceBytes.byteLength > MAX_STICKER_SOURCE_BYTES) {
        throw new Error(`Sticker ${sticker.id} exceeds the source file size limit`);
    }

    switch (sticker.format) {
        case StickerFormatType.PNG:
        case StickerFormatType.APNG:
            return {
                attachment: sourceBytes,
                name: `sticker-${sticker.id}.png`
            };
        case StickerFormatType.GIF:
            return {
                attachment: sourceBytes,
                name: `sticker-${sticker.id}.gif`
            };
        case StickerFormatType.Lottie: {
            const animation = parseLottie(sourceBytes.toString("utf8"));
            const width = Math.round(animation.width);
            const height = Math.round(animation.height);
            if (
                animation.duration > MAX_LOTTIE_DURATION_SECONDS ||
                animation.totalFrames > MAX_LOTTIE_FRAMES ||
                width <= 0 ||
                height <= 0 ||
                width > 320 ||
                height > 320
            ) {
                throw new Error(`Lottie sticker ${sticker.id} exceeds render limits`);
            }

            const gifBytes = await renderLottieGif(animation, {
                width,
                height,
                fps: 12,
                loops: 0
            });
            const attachment = Buffer.from(gifBytes);
            if (attachment.byteLength > MAX_RENDERED_STICKER_BYTES) {
                throw new Error(`Rendered sticker ${sticker.id} exceeds the upload limit`);
            }

            return {
                attachment,
                name: `sticker-${sticker.id}.gif`
            };
        }
        default:
            throw new Error(`Unsupported sticker format for sticker ${sticker.id}`);
    }
}

async function getStickerAttachment(sticker: Sticker): Promise<StickerAttachment> {
    const existingLoad = stickerAttachmentLoads.get(sticker.id);
    if (existingLoad) return existingLoad;

    const pending = createStickerAttachment(sticker);
    stickerAttachmentLoads.set(sticker.id, pending);
    try {
        return await pending;
    } finally {
        if (stickerAttachmentLoads.get(sticker.id) === pending) {
            stickerAttachmentLoads.delete(sticker.id);
        }
    }
}

export function invalidateProxyCache(userId: string) {
    proxyCache.delete(userId);
    proxyLoads.delete(userId);
}

async function getProxyMembers(db: Db, userId: string): Promise<ProxyMember[]> {
    const cached = proxyCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
        proxyCache.delete(userId);
        proxyCache.set(userId, cached);
        return cached.members;
    }
    proxyCache.delete(userId);

    const existingLoad = proxyLoads.get(userId);
    if (existingLoad) return existingLoad;

    const pending = (async () => {
        const system = await db.collection("systems")
            .findOne<{ systemID: string }>({ userId });
        if (!system) return [];

        return db.collection("members")
            .find<ProxyMember>({ systemID: system.systemID })
            .toArray();
    })();
    proxyLoads.set(userId, pending);

    try {
        const members = await pending;
        if (proxyLoads.get(userId) === pending) {
            proxyCache.set(userId, { members, expiresAt: Date.now() + PROXY_CACHE_TTL_MS });
            if (proxyCache.size > MAX_PROXY_CACHE_ENTRIES) {
                const oldestUserId = proxyCache.keys().next().value;
                if (oldestUserId) proxyCache.delete(oldestUserId);
            }
        }
        return members;
    } finally {
        if (proxyLoads.get(userId) === pending) proxyLoads.delete(userId);
    }
}

export async function setupProxyEvent(client: Client) {
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");
    const db = mongoClient.db("plurally");
    const mirrorCollection = db.collection<StoredEmojiMirror>("emojiMirrors");
    await mirrorCollection.createIndex({ sourceEmojiId: 1 }, { unique: true });

    const savedMirrors = await mirrorCollection.find({}).toArray();
    const emojiMirrors = new Map<string, EmojiMirror>();

    for (const mirror of savedMirrors) {
        emojiMirrors.set(mirror.sourceEmojiId, {
            appEmojiId: mirror.appEmojiId,
            appEmojiName: mirror.appEmojiName,
            animated: mirror.animated
        });
    }

    client.on(Events.MessageCreate, async (message) => {
        try {
            if (message.author.bot) return;

            const members = await getProxyMembers(db, message.author.id);
            const taggedMember = members.find(member => {
                const prefix = member.proxytag1 ?? "";
                const suffix = member.proxytag2 ?? "";
                if (prefix && suffix) {
                    return message.content.startsWith(prefix) && message.content.endsWith(suffix);
                }
                return Boolean((prefix && message.content.startsWith(prefix)) || (suffix && message.content.endsWith(suffix)));
            });
            const member = taggedMember ?? members.find(member => member.autoproxy === true);
            if (!member || !("createWebhook" in message.channel)) return;

            let content = message.content;
            if (taggedMember) {
                if (taggedMember.proxytag1 && content.startsWith(taggedMember.proxytag1)) {
                    content = content.slice(taggedMember.proxytag1.length);
                }
                if (taggedMember.proxytag2 && content.endsWith(taggedMember.proxytag2)) {
                    content = content.slice(0, -taggedMember.proxytag2.length);
                }
                content = content.trim();
            }
            const stickers = [...message.stickers.values()];
            if (!content && stickers.length === 0) return;

            const stickerFiles = await Promise.all(stickers.map(getStickerAttachment));
            const stickerFileSize = stickerFiles.reduce(
                (total, file) => total + file.attachment.byteLength,
                0
            );
            if (stickerFileSize > MAX_STICKER_MESSAGE_BYTES) {
                throw new Error("Combined sticker files exceed the proxy upload limit");
            }
            const rewrittenContent = await mirrorMessageEmojis(
                content,
                client,
                mirrorCollection,
                emojiMirrors
            );
            const channel = message.channel;
            let webhookPromise = proxyWebhooks.get(channel.id);
            if (webhookPromise) {
                proxyWebhooks.delete(channel.id);
                proxyWebhooks.set(channel.id, webhookPromise);
            } else {
                webhookPromise = channel.fetchWebhooks()
                    .then(async webhooks => {
                        const existingWebhook = webhooks.find(webhook =>
                            webhook.name === PROXY_WEBHOOK_NAME &&
                            webhook.owner?.id === client.user?.id
                        );
                        if (existingWebhook?.token) return existingWebhook;
                        if (existingWebhook) await existingWebhook.delete();
                        return channel.createWebhook({ name: PROXY_WEBHOOK_NAME });
                    })
                    .catch(error => {
                        proxyWebhooks.delete(channel.id);
                        throw error;
                    });
                proxyWebhooks.set(channel.id, webhookPromise);
                if (proxyWebhooks.size > MAX_PROXY_WEBHOOKS) {
                    const oldestChannelId = proxyWebhooks.keys().next().value;
                    if (oldestChannelId) proxyWebhooks.delete(oldestChannelId);
                }
            }

            const webhook = await webhookPromise;
            try {
                await webhook.send({
                    content: rewrittenContent || undefined,
                    username: member.displayname,
                    avatarURL: member.avatarUrl,
                    files: stickerFiles
                });
            } catch (error) {
                proxyWebhooks.delete(channel.id);
                throw error;
            }
            await message.delete();
        } catch (error) {
            console.error("Failed to proxy message:", error);
        }
    });
}
