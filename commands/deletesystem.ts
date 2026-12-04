import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";
import {invalidateProxyCache} from "../events/proxy";

export const data = new SlashCommandBuilder()
    .setName("deletesystem")
    .setDescription("Delete the entire system.")
.addStringOption(option =>
        option.setName('system')
            .setAutocomplete(true)
            .setDescription('The system to delete.')
            .setRequired(true)
    );

    export const execute = async (interaction: ChatInputCommandInteraction) => {
        await interaction.deferReply({ ephemeral: true });
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");

        const db = mongoClient.db("plurally");
        const selectedSystem = interaction.options.getString("system", true);
        const subsystemPrefix = "subsystem:";
        if (selectedSystem.startsWith(subsystemPrefix)) {
            const subsystemID = selectedSystem.slice(subsystemPrefix.length);
            const result = await db.collection("subsystems").deleteOne({
                userId: interaction.user.id,
                systemID: subsystemID
            });
            await interaction.editReply({
                content: result.deletedCount
                    ? "Subsystem deleted from database."
                    : "No subsystem found with this user."
            });
            return;
        }
        if (selectedSystem !== interaction.user.id) {
            await interaction.editReply({ content: "Please select a system or subsystem from the autocomplete list." });
            return;
        }

        const systemscollection = db.collection("systems");
        const system = await systemscollection.findOne({ userId: interaction.user.id });
        if (!system) {
            await interaction.editReply({ content: `No system found with this user.` });
            return;
        };
        await db.collection("systems").deleteOne(
            { userId: interaction.user.id }

        );
        await db.collection("members").deleteMany(
            { systemID: system.systemID }
        );
        invalidateProxyCache(interaction.user.id);
        await interaction.editReply({ content: `System deleted from database! All assigned members have been removed with it.` });
    }