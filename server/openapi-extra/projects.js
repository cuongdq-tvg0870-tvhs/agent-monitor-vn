/**
 * @file OpenAPI fragment for the Projects tree endpoint.
 */

const nullable = (type) => ({ type, nullable: true });
const string = { type: "string" };
const integer = { type: "integer" };
const boolean = { type: "boolean" };
const object = (properties) => ({
  type: "object",
  required: Object.keys(properties),
  properties,
});
const array = (items) => ({ type: "array", items });
const oneOf = (values) => ({ type: "string", enum: values });

const schemas = {
  ProjectTree: object({
    generatedAt: integer,
    relationsAvailable: boolean,
    projects: array(
      object({
        key: string,
        label: string,
        path: nullable("string"),
        kind: oneOf(["repo", "folder"]),
        counts: object({ working: integer, waiting: integer, done: integer, total: integer }),
        lastActivityAt: integer,
      })
    ),
    sessions: array({ $ref: "#/components/schemas/ProjectTreeSession" }),
  }),
  ProjectTreeSession: object({
    id: string,
    projectKey: string,
    parentId: nullable("string"),
    relation: { type: "string", enum: ["spawned", "forked", null], nullable: true },
    title: string,
    cwd: nullable("string"),
    folderLabel: string,
    status: oneOf(["working", "waiting", "error", "done"]),
    needsAction: nullable("string"),
    currentTool: nullable("string"),
    model: nullable("string"),
    startedAt: integer,
    lastActivityAt: integer,
    recap: nullable("string"),
    chatUrl: nullable("string"),
    prs: array(object({ number: integer, repo: string, url: string, state: string })),
    todo: { ...object({ done: integer, total: integer }), nullable: true },
    subagents: object({ total: integer, running: integer }),
    hasOutput: boolean,
    inRange: boolean,
    archived: boolean,
  }),
};

module.exports = {
  tags: [{ name: "Projects", description: "Sessions grouped by project, with parent/child links" }],
  schemas,
  paths: {
    "/api/projects/tree": {
      get: {
        tags: ["Projects"],
        operationId: "getProjectTree",
        summary: "Session tree by project",
        description:
          "Parent/child links come read-only from the Claude desktop app's session records; " +
          "`relationsAvailable` is false when they are not on this machine.",
        parameters: [
          {
            name: "group",
            in: "query",
            schema: { type: "string", enum: ["repo", "folder"], default: "repo" },
          },
          {
            name: "since",
            in: "query",
            description: "Epoch milliseconds; omit for all sessions",
            schema: { type: "integer", minimum: 0 },
          },
        ],
        responses: {
          200: {
            description: "Projects and sessions",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ProjectTree" } },
            },
          },
          400: { description: "Invalid group or since" },
        },
      },
    },
  },
};
