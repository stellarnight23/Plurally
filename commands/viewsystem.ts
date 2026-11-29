import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('viewsystem')
    .setDescription('Views your current system.')

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });

    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const systemsCollection = mongoClient.db("plurally").collection("systems");
    const user = await systemsCollection.findOne({ userId: interaction.user.id });

    if (!user?.system) {
        await interaction.editReply({ content: 'You do not have a system yet.' });
        return;
    }

    const membersCollection = mongoClient.db("plurally").collection("members");
    const members = await membersCollection
        .find({ systemID: user.systemID })
        .toArray();
    const memberList = members.length
        ? members.map(member => `- ${member.name}`).join('\n')
        : 'No members yet.';

    await interaction.editReply({ content: `Your system is: ${user.system.name}\nMembers: \n${memberList}` });
};