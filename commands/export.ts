import {SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { connectToMongoDB } from "../events/mongodb";

export const data = new SlashCommandBuilder()
    .setName("export")
    .setDescription("Exports your system to a JSON file.")
    .addStringOption(option =>
        option.setName("system")
            .setDescription("The system to export.")
            .setAutocomplete(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });
    const client = await connectToMongoDB();
    if (!client) {
        throw new Error("Failed to connect to MongoDB.");
    }
    const db = client.db("plurally");
    const system = await db.collection("systems").findOne({ userId: interaction.user.id });
    if (!system) {
        await interaction.editReply("You don't have a system to export.");
        return;
    }
    const members = await db.collection("members").find({ systemID: system.systemID }).toArray();
    interaction.editReply({
        content: "Here is your exported system:",
        files: [{
            name: "system.json",
            attachment: Buffer.from(JSON.stringify({ system, members }))
        }]
    });
};