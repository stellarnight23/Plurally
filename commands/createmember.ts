import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('createmember')
    .setDescription('Creates a new member in your system.')
    .addStringOption(option =>
        option.setName('name')
            .setDescription('The name of the member to create.')
            .setRequired(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const systemsCollection = mongoClient.db("plurally").collection("systems");
    const system = await systemsCollection.findOne({ userId: interaction.user.id });
    const usersCollection = mongoClient.db("plurally").collection("members");
    const memberName = interaction.options.getString('name');

    if (!system) {
        await interaction.editReply({ content: 'You do not have a system yet. Please create a system first.' });
        return;
    }
    await usersCollection.insertOne({
        systemID: system.systemID,
        name: memberName,
        createdAt: new Date()
    });
    await interaction.editReply({
        content: `Added a new member with the name: "${memberName}" to your system!`
    });
}