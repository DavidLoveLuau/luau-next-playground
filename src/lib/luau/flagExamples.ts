import {
  classFlag, constraintsFlag, defaultsFlag, exportFlag, ifLocalFlag,
  namedPacksFlag, partialInferenceFlag, whileLocalFlag,
} from '$lib/editor/experimentalSyntax';

type FlagExample = { file: string; flags: string[]; code: string };
const classRuntime = 'DebugLuauUserDefinedClassesRuntime';
const classes: FlagExample = {
  file: 'classes',
  flags: [classFlag, classRuntime],
  code: `local open class Counter
    private _value: number

    public function __init(self, value: number)
        self._value = value
    end

    public function get(self): number
        return self._value
    end
end

local class Score extends Counter
    public function __init(self, value: number)
        Counter.__init(self, value)
    end
end

local score = Score(42)
print(score:get())
`,
};

export const flagExamples: Record<string, FlagExample> = {
  [classFlag]: classes,
  [classRuntime]: classes,
  [namedPacksFlag]: {
    file: 'named-type-packs',
    flags: [namedPacksFlag],
    code: `type Callback<T...> = (T...) -> ()
local show: Callback<(name: string, count: number)> = function(name, count)
    print(name, count)
end
show("Luau", 42)
`,
  },
  [constraintsFlag]: {
    file: 'generic-constraints',
    flags: [constraintsFlag],
    code: `local function double<T: number>(value: T): number
    return value * 2
end
print(double(21))
`,
  },
  [defaultsFlag]: {
    file: 'generic-defaults',
    flags: [defaultsFlag],
    code: `local function empty<T = string>(): {T}
    return {}
end
local values = empty()
table.insert(values, "Luau")
print(values[1])
`,
  },
  [partialInferenceFlag]: {
    file: 'partial-generic-inference',
    flags: [constraintsFlag, partialInferenceFlag],
    code: `local function keep<T, R: T>(record: R): R
    return record
end
local record = keep<<{ read id: number }>>({ id = 42, label = "Luau" })
print(record.label)
`,
  },
  [exportFlag]: {
    file: 'export-values',
    flags: [exportFlag],
    code: `export local answer = 42
print(answer)
`,
  },
  [ifLocalFlag]: {
    file: 'if-local',
    flags: [ifLocalFlag],
    code: `local values: { [string]: number? } = { answer = 42 }
if local answer = values.answer then
    print(answer)
end
`,
  },
  [whileLocalFlag]: {
    file: 'while-local',
    flags: [whileLocalFlag],
    code: `local values = { 42 }
while local value = table.remove(values) do
    print(value)
end
`,
  },
};
