/**
 * @file OpenAPI fragment for pairing phones with the read-only phone port.
 */

const integer = { type: "integer", description: "Epoch milliseconds" };
const string = { type: "string" };
const object = (properties) => ({
  type: "object",
  required: Object.keys(properties),
  properties,
});
const json = (description, schema) => ({
  description,
  content: { "application/json": { schema } },
});
const localOnly = { description: "Not called from this machine" };

module.exports = {
  tags: [
    { name: "Phone", description: "Pairing for the read-only phone view (this machine only)" },
  ],
  schemas: {
    PhoneDevice: object({
      id: string,
      name: string,
      createdAt: integer,
      expiresAt: integer,
      lastSeenAt: integer,
    }),
  },
  paths: {
    "/api/phone/status": {
      get: {
        tags: ["Phone"],
        operationId: "getPhoneStatus",
        summary: "Phone view state and paired devices",
        responses: {
          200: json(
            "State",
            object({
              enabled: { type: "boolean" },
              url: { type: "string", nullable: true },
              devices: { type: "array", items: { $ref: "#/components/schemas/PhoneDevice" } },
            })
          ),
          403: localOnly,
        },
      },
    },
    "/api/phone/codes": {
      post: {
        tags: ["Phone"],
        operationId: "createPhoneCode",
        summary: "Create a one-time pairing code",
        description: "Valid for 5 minutes and one device. A new code replaces the previous one.",
        responses: {
          201: json("Code", object({ code: string, pairUrl: string, expiresAt: integer })),
          403: localOnly,
          409: { description: "The phone view is off or its address is unknown" },
        },
      },
    },
    "/api/phone/devices/{id}": {
      delete: {
        tags: ["Phone"],
        operationId: "disconnectPhone",
        summary: "Disconnect a paired device",
        parameters: [{ name: "id", in: "path", required: true, schema: string }],
        responses: {
          204: { description: "Disconnected" },
          403: localOnly,
          404: { description: "Device not found" },
        },
      },
    },
  },
};
