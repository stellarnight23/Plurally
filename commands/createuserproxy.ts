import {
    ApplicationIntegrationType,
    InteractionContextType,
    SlashCommandBuilder,
    type ChatInputCommandInteraction
} from "discord.js";
import { showProxyTokenModal } from "../events/userproxies";

export const data = new SlashCommandBuilder()
    .setName("createuserproxy")
    .setDescription("Connects a bot to one of your members.")
    .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    .setContexts(InteractionContextType.Guild, InteractionContextType.BotDM)
    .addStringOption(option =>
        option.setName("member")
            .setAutocomplete(true)
            .setDescription("The member to connect the bot to.")
            .setRequired(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await showProxyTokenModal(
        interaction,
        interaction.options.getString("member", true)
    );
};
