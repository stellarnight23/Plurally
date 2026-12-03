import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { deleteUserProxy } from "../events/userproxies";

export const data = new SlashCommandBuilder()
    .setName("deleteuserproxy")
    .setDescription("Disconnect one of your proxy bots.")
    .addStringOption(option =>
        option.setName("proxy")
            .setAutocomplete(true)
            .setDescription("The proxy bot to disconnect.")
            .setRequired(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });

    const deleted = await deleteUserProxy(
        interaction.user.id,
        interaction.options.getString("proxy", true)
    );

    await interaction.editReply(
        deleted
            ? "Proxy bot disconnected and removed."
            : "No matching proxy bot was found in your connections."
    );
};
