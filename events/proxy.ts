import { Client, Events } from "discord.js";
import { connectToMongoDB } from "./mongodb";

type ProxyMember = {
    username: string;
    displayname: string;
    avatarUrl?: string;
    proxytag1?: string;
    proxytag2?: string;
    autoproxy?: boolean;
};

export async function setupProxyEvent(client: Client) {
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const db = mongoClient.db("plurally");

    client.on(Events.MessageCreate, async (message) => {
        try {
            if (message.author.bot) return;

            const system = await db.collection("systems")
                .findOne<{ systemID: string }>({ userId: message.author.id });
            if (!system) return;

            const members = await db.collection("members")
                .find<ProxyMember>({ systemID: system.systemID })
                .toArray();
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
            if (!content) return;
            const webhook = await message.channel.createWebhook({
                name: member.displayname,
                avatar: member.avatarUrl
            });
            await webhook.send({
                content,
                username: member.displayname,
                avatarURL: member.avatarUrl
            });
            await message.delete();
            await webhook.delete();
        } catch (error) {
            console.error("Failed to proxy message:", error);
        }
    });
}
