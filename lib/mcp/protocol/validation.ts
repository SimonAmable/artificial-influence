import Ajv2020 from "ajv/dist/2020"

const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false })
const validators = new WeakMap<object, ReturnType<typeof ajv.compile>>()

export function validateSchema(schema: Record<string, unknown>, value: unknown) {
  let validate = validators.get(schema)
  if (!validate) { validate = ajv.compile(schema); validators.set(schema, validate) }
  if (validate(value)) return null
  return ajv.errorsText(validate.errors, { separator: "; ", dataVar: "arguments" })
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}
