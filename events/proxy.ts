import { Client, Events } from "discord.js";
import { connectToMongoDB } from "./mongodb";

type ProxyMember = {
    name: string;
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
            const taggedMember = members.find(member =>
                typeof member.proxytag1 === "string" &&
                member.proxytag1.length > 0 &&
                typeof member.proxytag2 === "string" &&
                member.proxytag2.length > 0 &&
                (message.content.startsWith(member.proxytag1) || message.content.endsWith(member.proxytag2))
            );
            const member = taggedMember ?? members.find(member => member.autoproxy === true);
            if (!member || !("createWebhook" in message.channel)) return;

            const content = taggedMember &&
                typeof taggedMember.proxytag1 === "string" &&
                typeof taggedMember.proxytag2 === "string"
                ? message.content.startsWith(taggedMember.proxytag1)
                    ? message.content.slice(taggedMember.proxytag1.length).trimStart()
                    : message.content.slice(0, -taggedMember.proxytag2.length).trimEnd()
                : message.content;
            if (!content) return;
            const webhook = await message.channel.createWebhook({
                name: member.name,
                avatar: member.avatarUrl
            });
            await webhook.send({
                content,
                username: member.name,
                avatarURL: member.avatarUrl
            });
            await message.delete();
            await webhook.delete();
        } catch (error) {
            console.error("Failed to proxy message:", error);
        }
    });
}
