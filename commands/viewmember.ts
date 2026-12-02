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

    const systemsCollection = mongoClient.db("plurally").collection("systems");
    const user = await systemsCollection.findOne({ userId: interaction.user.id });
    const membersCollection = mongoClient.db("plurally").collection("members");
    if (!user?.system) {
        await interaction.editReply({ content: 'You do not have a system yet.' });
        return;
    }
    if (interaction.options.getString('member')) {
        const member = await membersCollection.findOne({ systemID: user?.systemID, name: interaction.options.getString('member') });
        if (!member) {
            await interaction.editReply({ content: `Member "${interaction.options.getString('member')}" not found in your system.` });
            return;
        }
        await interaction.editReply({ content: `Name: ${member.name}\nPronouns: ${member.pronouns}\nProxy tags: ${member.proxytag1} Text ${member.proxytag2}\nAutoproxy: ${member.autoproxy}` });
    }

};