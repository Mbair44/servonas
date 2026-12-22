import {z} from "zod";
import {uuidSchema,isoDateTimeSchema} from "./common.ts";

export const assignmentTargetSchema=z.enum(["job","delivery","pickup","both"]);
export type AssignmentTarget=z.infer<typeof assignmentTargetSchema>;
const assignmentPerson=z.object({id:uuidSchema,technicianId:uuidSchema,role:z.enum(["primary","secondary"])});
export const assignmentWindowSchema=z.object({
  type:z.enum(["job","delivery","pickup"]),operationId:uuidSchema.nullable(),
  startsAt:isoDateTimeSchema.nullable(),endsAt:isoDateTimeSchema.nullable(),confirmed:z.boolean(),
  editable:z.boolean(),inheritsJob:z.boolean().optional(),assignments:z.array(assignmentPerson),
});
export const assignmentContextSchema=z.object({
  jobId:uuidSchema,jobNumber:z.number().int(),title:z.string(),timezone:z.string(),
  windows:z.array(assignmentWindowSchema),
  employees:z.array(z.object({id:uuidSchema,name:z.string(),conflict:z.string().nullable().optional()})),
});
export type AssignmentContext=z.infer<typeof assignmentContextSchema>;
export type AssignmentWindow=z.infer<typeof assignmentWindowSchema>;
export const assignmentRequestSchema=z.object({
  target:assignmentTargetSchema,technicianId:uuidSchema.nullable(),requestId:uuidSchema,
  expected:z.array(z.object({type:z.enum(["job","delivery","pickup"]),primaryId:uuidSchema.nullable()})).min(1).max(2),
}).strict();
export type AssignmentRequest=z.infer<typeof assignmentRequestSchema>;
export const assignmentResultSchema=z.object({results:z.array(z.object({
  type:z.enum(["job","delivery","pickup"]),ok:z.boolean(),message:z.string().optional(),
}))});
export const assignmentContextResponse=z.object({data:assignmentContextSchema});
export const assignmentResultResponse=z.object({data:assignmentResultSchema});
export type AssignmentResult=z.infer<typeof assignmentResultSchema>;

export const assignmentAvailabilityResponse=z.object({data:z.object({conflict:z.string().nullable()})});
