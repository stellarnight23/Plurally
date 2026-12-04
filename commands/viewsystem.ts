import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('viewsystem')
    .setDescription('Views your current system.')
    .addStringOption(option =>
        option.setName('system')
            .setAutocomplete(true)
            .setDescription('The system to view.')
            .setRequired(false)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });

    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const systemsCollection = mongoClient.db("plurally").collection("systems");
    const system = await systemsCollection.findOne({ userId: interaction.user.id });

    if (!system?.system) {
        await interaction.editReply({ content: 'You do not have a system yet.' });
        return;
    }

    const membersCollection = mongoClient.db("plurally").collection("members");
    const members = await membersCollection
        .find({ systemID: system.systemID })
        .toArray();
    const memberList = members.length
        ? members.map(member => `- ${member.username}`).join('\n')
        : 'No members yet.';

    await interaction.editReply({ content: `Your system is: ${system.system.name}\nMembers: \n${memberList}\nthis is a ${system.type}` });
};