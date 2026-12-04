import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('createsubsystem')
    .setDescription('Creates a new subsystem.')
    .addStringOption(option =>
        option.setName('name')
            .setDescription('The name of the subsystem')
            .setRequired(true)
    )
    .addStringOption(option =>
        option.setName('description')
            .setDescription('The description of the subsystem')
            .setRequired(false)
    )
    .addAttachmentOption(option =>
        option.setName('icon')
            .setDescription('An icon for the subsystem')
            .setRequired(false)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const usersCollection = mongoClient.db("plurally").collection("subsystems");
    const user = await usersCollection.findOne({ userId: interaction.user.id });

    if (user?.system) {
        await interaction.editReply({ content: 'You already have a system! try creating a subsystem instead if that\'s what you\'re trying to do.' });
    } else {
        await usersCollection.insertOne({
            userId: interaction.user.id,
            systemID: interaction.user.id + interaction.options.getString('name'),
            system: { name: interaction.options.getString('name'), description: interaction.options.getString('description'), icon: interaction.options.getAttachment('icon'), createdAt: new Date() },
            type: "subsystem"
        });
        await interaction.editReply({ content: 'Your subsystem has been created with the name: ' + (interaction.options.getString('name')) + '!' });
    }
}