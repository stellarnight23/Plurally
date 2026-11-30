import { Client, Events } from "discord.js";
import { connectToMongoDB } from "./mongodb";

type ProxyMember = {
    name: string;
    avatarUrl?: string;
    proxytags?: string;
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
                typeof member.proxytags === "string" &&
                member.proxytags.length > 0 &&
                message.content.startsWith(member.proxytags)
            );
            const member = taggedMember ?? members.find(member => member.autoproxy === true);
            if (!member || !("createWebhook" in message.channel)) return;

            const content = taggedMember && taggedMember.proxytags
                ? message.content.slice(taggedMember.proxytags.length).trimStart()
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
        } catch (error) {
            console.error("Failed to proxy message:", error);
        }
    });
}
