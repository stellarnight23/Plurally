import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('viewmember')
    .setDescription('Views a member in your system.')
    .addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member you want to view.')
            .setRequired(false)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });

    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const db = mongoClient.db("plurally");
    const system = await db.collection("systems").findOne<{ systemID: string; system?: { name?: string } }>({
        userId: interaction.user.id
    });
    if (!system?.system) {
        await interaction.editReply({ content: 'You do not have a system yet.' });
        return;
    }

    const memberName = interaction.options.getString('member');
    if (!memberName) {
        await interaction.editReply({ content: 'Select a member to view.' });
        return;
    }

    const member = await db.collection("members").findOne<{
        username: string;
        displayname?: string;
        pronouns?: string;
        proxytag1?: string;
        proxytag2?: string;
        autoproxy?: boolean;
    }>({ systemID: system.systemID, username: memberName });
    if (!member) {
        await interaction.editReply({ content: `Member "${memberName}" not found in your system.` });
        return;
    }

    await interaction.editReply({
        content: `Name: ${member.displayname || member.username}\nUsername: ${member.username}\nPronouns: ${member.pronouns || "Not specified"}\nProxy tags: ${member.proxytag1 ?? "None"} Text ${member.proxytag2 ?? "None"}\nAutoproxy: ${member.autoproxy ? "Enabled" : "Disabled"}`
    });
};