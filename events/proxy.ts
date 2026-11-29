import { Client, GatewayIntentBits, Collection, Events, REST, Routes, type ChatInputCommandInteraction, type SlashCommandBuilder } from "discord.js";
import { connectToMongoDB } from '../events/mongodb';

export async function setupProxyEvent(client: Client) {
    const mongoClient = await connectToMongoDB();
    try {
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");
        client.on(Events.MessageCreate, async (message) => {
            if (message.author.bot) return;
            if (!mongoClient) return;
            const db = mongoClient.db("plurally");
            const system = await db.collection("systems")
                .findOne<{ systemID: string }>({ userId: message.author.id });
            if (!system) return;

            const member = await db.collection("members")
                .findOne<{ name: string; avatarURL?: string }>({
                    systemID: system.systemID,
                    autoproxy: true
                });
            if (!member) return;
            if (!("createWebhook" in message.channel)) return;
            const webhook = await message.channel.createWebhook({
                name: member.name,
                avatar: member.avatarURL
            });
            await message.delete();
            await webhook.send({
                content: message.content,
                username: member.name,
                avatarURL: member.avatarURL
            });
        });
    } catch (error) {
        console.error('Error occurred while setting up the proxy event:', error);
    }
}