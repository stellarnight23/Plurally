import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";

export const data = new SlashCommandBuilder()
    .setName("deletemember")
    .setDescription("Delete a member from the system.")
.addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member to delete.')
            .setRequired(true)
    );

    export const execute = async (interaction: ChatInputCommandInteraction) => {
        await interaction.deferReply({ ephemeral: true });
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");

        const db = mongoClient.db("plurally");
        const memberscollection = db.collection("members");
        const member = await memberscollection.findOne({ userId: interaction.user.id });
        if (!member) {
            await interaction.editReply({ content: `No member found with this user.` });
            return;
        }
        await db.collection("members").deleteOne(
            { userId: interaction.user.id }
        );
        await interaction.editReply({ content: `Member deleted from system!` });
    }
