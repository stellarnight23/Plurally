import {EmbedBuilder, ActionRowBuilder, SlashCommandBuilder, type ChatInputCommandInteraction, StringSelectMenuBuilder} from "discord.js";
import {connectToMongoDB} from "../events/mongodb.ts";

export const data = new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("View your dashboard");

export async function execute(interaction: ChatInputCommandInteraction) {
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) {
        await interaction.reply("Failed to connect to the database.");
        return;
    }
    const db = mongoClient.db("plurally");
    const systemCollection = db.collection("systems");
    const system = await systemCollection.findOne({ userId: interaction.user.id });
    if (!system) {
        await interaction.reply("You do not have a system yet.");
        return;
    }
    const subsystemCollection = db.collection("subsystems");
    const subsystems = await subsystemCollection.find({ userId: interaction.user.id }).toArray();
    const membersCollection = db.collection("members");
    const memberslist = membersCollection ? await membersCollection.find({ systemID: system.systemID }).toArray()
        : [];
    const subsystemslist = subsystemCollection
        ? await subsystemCollection.find({ systemID: system.systemID }).toArray()
        : [];
    const embed = new EmbedBuilder()
        .setColor("#ff6200")
        .setTitle(system?.system?.name + " system")
        .setFields(
            { name: "Subsystems:", value: subsystems.length ? subsystems.map(s => s.system?.name).join(", ") : "No subsystems yet." },
            { name: "Members:", value: memberslist.length ? memberslist.map(m => m.username).join("\n") : "No members yet."},
        )
    if (system?.system?.icon?.url) {
        embed.setImage(system?.system?.icon?.url || "")
    }
    ;
    const menu = new StringSelectMenuBuilder()
        .setCustomId("dashboard_menu")
        .setPlaceholder("Select an option")
        .addOptions(...[
            {
                label: "Manage Subsystems",
                value: "manage_subsystems",
            },
            {
                label: "Manage members",
                value: "manage_members",
            },
            {
                label: "Edit System",
                value: "edit_system",
            },
            {
                label: "Create Member",
                value: "create_member",
            },
            {
                label: "Create Subsystem",
                value: "create_subsystem",
            },
        ]);
    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    await interaction.reply({ embeds: [embed], components: [row] });
}