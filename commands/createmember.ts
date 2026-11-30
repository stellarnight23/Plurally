import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('createmember')
    .setDescription('Creates a new member in your system.')
    .addStringOption(option =>
        option.setName('name')
            .setDescription('The name of the member to create.')
            .setRequired(true)
    )
    .addAttachmentOption(option =>
        option.setName('pfp')
            .setDescription('The profile picture of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('pronouns')
            .setDescription('The pronouns of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('proxytag')
            .setDescription('The proxy tag of the member to create. (prefix, e.g {prefix}text')
            .setRequired(false)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const systemsCollection = mongoClient.db("plurally").collection("systems");
    const system = await systemsCollection.findOne({ userId: interaction.user.id });
    const usersCollection = mongoClient.db("plurally").collection("members");
    const memberName = interaction.options.getString('name');
    const avatarUrl = interaction.options.getAttachment('pfp')?.url;
    const pronouns = interaction.options.getString('pronouns');
    const proxytags = interaction.options.getString('proxytag');

    if (!system) {
        await interaction.editReply({ content: 'You do not have a system yet. Please create a system first.' });
        return;
    }
    await usersCollection.insertOne({
        systemID: system.systemID,
        name: memberName,
        avatarUrl: avatarUrl,
        pronouns: pronouns,
        proxytags: proxytags,
        createdAt: new Date()
    });
    await interaction.editReply({
        content: `Added a new member with the name: "${memberName}" to your system!`
    });
}