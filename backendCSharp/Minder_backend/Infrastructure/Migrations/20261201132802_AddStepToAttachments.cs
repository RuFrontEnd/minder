using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddStepToAttachments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_attachments_owner_id_content_hash",
                table: "attachments");

            migrationBuilder.AlterColumn<string>(
                name: "storage_upload_id",
                table: "upload_sessions",
                type: "text",
                nullable: false,
                defaultValue: "",
                oldClrType: typeof(string),
                oldType: "text",
                oldNullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "step_id",
                table: "attachments",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_attachments_owner_id",
                table: "attachments",
                column: "owner_id");

            migrationBuilder.CreateIndex(
                name: "IX_attachments_step_id",
                table: "attachments",
                column: "step_id");

            migrationBuilder.AddForeignKey(
                name: "FK_attachments_steps_step_id",
                table: "attachments",
                column: "step_id",
                principalTable: "steps",
                principalColumn: "id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_attachments_steps_step_id",
                table: "attachments");

            migrationBuilder.DropIndex(
                name: "IX_attachments_owner_id",
                table: "attachments");

            migrationBuilder.DropIndex(
                name: "IX_attachments_step_id",
                table: "attachments");

            migrationBuilder.DropColumn(
                name: "step_id",
                table: "attachments");

            migrationBuilder.AlterColumn<string>(
                name: "storage_upload_id",
                table: "upload_sessions",
                type: "text",
                nullable: true,
                oldClrType: typeof(string),
                oldType: "text");

            migrationBuilder.CreateIndex(
                name: "IX_attachments_owner_id_content_hash",
                table: "attachments",
                columns: new[] { "owner_id", "content_hash" });
        }
    }
}
