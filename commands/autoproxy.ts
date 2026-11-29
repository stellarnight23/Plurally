import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';



export const data = new SlashCommandBuilder()
    .setName('autoproxy')
    .setDescription('Autoproxies as a member.')
    .addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member you want to autoproxy as.')
            .setRequired(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB");

    const db = mongoClient.db("plurally");
    const system = await db.collection("systems").findOne({ userId: interaction.user.id });
    if (!system) {
        await interaction.editReply({ content: 'You do not have a system yet. Please create a system first.' });
        return;
    }
    const membersCollection = mongoClient.db("plurally").collection("members");
    const memberName = interaction.options.getString('member');
    const member = system ? await membersCollection.findOne({ systemID: system.systemID, name: memberName }) : null;

    if (!member) {
        await interaction.editReply({ content: `No member found with the name: ${memberName}` });
        return;
    }
    await interaction.editReply({ content: `You are now autoproxying as: ${memberName}` });
    await membersCollection.updateOne(
        { _id: member._id },
        { $set: { autoproxy: true } }
    );
}