import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";

export const data = new SlashCommandBuilder()
    .setName("editsystem")
    .setDescription("Edit the system settings.")
    .addStringOption(option =>
        option.setName("system")
            .setAutocomplete(true)
            .setDescription("The system to edit.")
            .setRequired(true)
    )
    .addStringOption(option =>
        option.setName("name")
            .setDescription("the name of the system.")
            .setRequired(false)
            .setMaxLength(100)
    )
    .addStringOption(option =>
        option.setName("description")
            .setDescription("The description of the system.")
            .setRequired(false)
            .setMaxLength(1000)
    )
    .addAttachmentOption(option =>
        option.setName("icon")
            .setDescription("The new icon for the system.")
            .setRequired(false)
    );

    export const execute = async (interaction: ChatInputCommandInteraction) => {
        await interaction.deferReply({ ephemeral: true });
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");

        const db = mongoClient.db("plurally");
        const systemsCollection = db.collection("systems");
        const system = await systemsCollection.findOne({ userId: interaction.user.id });
        if (!system) {
            await interaction.editReply({ content: `No system found for this user.` });
            return;
        }
        const name = interaction.options.getString("name", true);
        const description = interaction.options.getString("description", true);
        const icon = interaction.options.getAttachment("icon");
        await db.collection("systems").updateOne(
            { userId: interaction.user.id },
            { $set: { "system.name": name, "system.description": description, "system.icon": icon } }
        );
        await interaction.editReply({ content: `System settings updated!` });
    }