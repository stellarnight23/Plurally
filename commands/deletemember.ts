import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";
import {invalidateProxyCache} from "../events/proxy";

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
        const system = await db.collection("systems").findOne<{ systemID: string }>({
            userId: interaction.user.id
        });
        if (!system) {
            await interaction.editReply({ content: "You do not have a system yet." });
            return;
        }

        const memberName = interaction.options.getString("member", true);
        const member = await db.collection("members").findOne({
            systemID: system.systemID,
            username: memberName
        });
        if (!member) {
            await interaction.editReply({ content: `Member "${memberName}" not found in your system.` });
            return;
        }

        const result = await db.collection("members").deleteOne({
            _id: member._id,
            systemID: system.systemID
        });
        if (result.deletedCount === 0) {
            await interaction.editReply({ content: `Member "${memberName}" no longer exists in your system.` });
            return;
        }
        invalidateProxyCache(interaction.user.id);
        await interaction.editReply({ content: `Member "${memberName}" deleted from your system.` });
    }
