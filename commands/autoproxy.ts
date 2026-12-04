import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';
import { invalidateProxyCache } from '../events/proxy';



export const data = new SlashCommandBuilder()
    .setName('autoproxy')
    .setDescription('Autoproxies as a member.')
    .addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member you want to autoproxy as.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName("toggle")
            .setChoices(
                { name: "Enable", value: "enable" },
                { name: "Disable", value: "disable" }
            )
            .setDescription("Toggle the autoproxy status.")
            .setRequired(false)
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
    const toggle = interaction.options.getString('toggle');

    if (toggle === 'disable') {
        await membersCollection.updateMany(
            { systemID: system.systemID },
            { $set: { autoproxy: false } }
        );
        invalidateProxyCache(interaction.user.id);
        await interaction.editReply({ content: 'Autoproxy has been disabled.' });
        return;
    }

    if (toggle !== 'enable') {
        await interaction.editReply({ content: 'Please choose Enable or Disable for the toggle option.' });
        return;
    }

    const memberName = interaction.options.getString('member');
    if (!memberName) {
        await interaction.editReply({ content: 'Select a member to enable autoproxy.' });
        return;
    }

    const member = await membersCollection.findOne({ systemID: system.systemID, username: memberName });
    if (!member) {
        await interaction.editReply({ content: `No member found with the name: ${memberName}` });
        return;
    }

    await membersCollection.updateOne(
        { _id: member._id },
        { $set: { autoproxy: true } }
    );
    invalidateProxyCache(interaction.user.id);
    await interaction.editReply({ content: `You are now autoproxying as: ${memberName}` });
}