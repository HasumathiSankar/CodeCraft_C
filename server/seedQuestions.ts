import { AdminQuestion } from '../src/types.ts';

const DEFAULT_TEMPLATE = `#include <stdio.h>

int main() {
    // Write your C program here

    return 0;
}`;

const ts = () => new Date().toISOString();

function buildTableOutput(n: number): string {
  const lines: string[] = [];
  for (let i = 1; i <= 10; i++) {
    lines.push(`${n} x ${i} = ${n * i}`);
  }
  return lines.join('\n');
}

/**
 * Official 50-question / 100-mark CodeCraft C examination bank.
 *
 * Section A – MCQ (Q1–Q25): 25 questions × 2 marks = 50 marks (15 Very Beginner, 7 Easy, 3 Intermediate)
 * Section B – Coding (Q26–Q35): 10 questions × 2 marks = 20 marks (6 Very Beginner, 2 Easy, 2 Intermediate)
 * Section C – Output Prediction (Q36–Q50): 15 questions × 2 marks = 30 marks (4 options each)
 */
export function createSeedQuestions(): AdminQuestion[] {
  const now = ts();

  const sectionA: AdminQuestion[] = [
    // --- VERY BEGINNER (Q1–Q15) ---
    {
      id: 'q-a-01', questionNumber: 1, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Standard Entry Point',
      prompt: 'Which function serves as the mandatory entry point of a hosted C11 program?',
      options: [
        { key: 'A', text: 'start()' },
        { key: 'B', text: 'main()' },
        { key: 'C', text: 'init()' },
        { key: 'D', text: 'execute()' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-02', questionNumber: 2, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Size of char',
      prompt: 'According to the C11 standard, what is the guaranteed value of sizeof(char) in bytes?',
      options: [
        { key: 'A', text: '1' },
        { key: 'B', text: '2' },
        { key: 'C', text: '4' },
        { key: 'D', text: 'Depends on compiler architecture' },
      ],
      correctAnswer: 'A',
    },
    {
      id: 'q-a-03', questionNumber: 3, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Integer Format Specifier',
      prompt: 'Which format specifier is used to read or print a signed decimal integer in scanf() and printf()?',
      options: [
        { key: 'A', text: '%f' },
        { key: 'B', text: '%c' },
        { key: 'C', text: '%d' },
        { key: 'D', text: '%s' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-04', questionNumber: 4, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Standard Input/Output Header',
      prompt: 'Which header file must be included to use printf() and scanf() in C?',
      options: [
        { key: 'A', text: '<math.h>' },
        { key: 'B', text: '<stdio.h>' },
        { key: 'C', text: '<string.h>' },
        { key: 'D', text: '<ctype.h>' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-05', questionNumber: 5, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Loop Execution Guarantee',
      prompt: 'Which C loop is guaranteed to execute its body at least once even when the condition is initially false?',
      options: [
        { key: 'A', text: 'for loop' },
        { key: 'B', text: 'while loop' },
        { key: 'C', text: 'do-while loop' },
        { key: 'D', text: 'Nested while loop' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-06', questionNumber: 6, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Statement Terminator',
      prompt: 'Which symbol terminates every simple statement in the C programming language?',
      options: [
        { key: 'A', text: 'Colon (:)' },
        { key: 'B', text: 'Semicolon (;)' },
        { key: 'C', text: 'Comma (,)' },
        { key: 'D', text: 'Period (.)' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-07', questionNumber: 7, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'String Termination Character',
      prompt: 'What character automatically terminates every valid C string literal?',
      options: [
        { key: 'A', text: "'\\n'" },
        { key: 'B', text: "'\\0'" },
        { key: 'C', text: "'\\t'" },
        { key: 'D', text: 'EOF' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-08', questionNumber: 8, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'First Array Index',
      prompt: 'In C, array indexing is zero-based; what is the index of the first element of an array?',
      options: [
        { key: 'A', text: '0' },
        { key: 'B', text: '1' },
        { key: 'C', text: '-1' },
        { key: 'D', text: 'Depends on data type' },
      ],
      correctAnswer: 'A',
    },
    {
      id: 'q-a-09', questionNumber: 9, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Keyword to Skip Iteration',
      prompt: 'Inside a loop, which statement skips the remaining body of the current iteration and moves to the next iteration?',
      options: [
        { key: 'A', text: 'break' },
        { key: 'B', text: 'return' },
        { key: 'C', text: 'continue' },
        { key: 'D', text: 'goto' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-10', questionNumber: 10, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Compile-Time Size Operator',
      prompt: 'Which unary operator in C returns the storage size of a type or variable in bytes?',
      options: [
        { key: 'A', text: 'length' },
        { key: 'B', text: 'sizeof' },
        { key: 'C', text: 'count' },
        { key: 'D', text: 'bytes' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-11', questionNumber: 11, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Pointer Address-Of Operator',
      prompt: 'Which operator returns the memory address of a variable in C?',
      options: [
        { key: 'A', text: '*' },
        { key: 'B', text: '&' },
        { key: 'C', text: '#' },
        { key: 'D', text: '@' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-12', questionNumber: 12, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Constant Qualifier',
      prompt: 'Which qualifier marks a variable as read-only so its value cannot be modified through that identifier?',
      options: [
        { key: 'A', text: 'final' },
        { key: 'B', text: 'readonly' },
        { key: 'C', text: 'const' },
        { key: 'D', text: 'fixed' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-13', questionNumber: 13, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'String Length Function',
      prompt: 'Which standard library function returns the number of characters in a C string (excluding the null byte)?',
      options: [
        { key: 'A', text: 'strsize()' },
        { key: 'B', text: 'strlen()' },
        { key: 'C', text: 'strcount()' },
        { key: 'D', text: 'strcap()' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-14', questionNumber: 14, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Header for String Functions',
      prompt: 'Which standard header file declares strlen(), strcpy(), and strcmp()?',
      options: [
        { key: 'A', text: '<stdio.h>' },
        { key: 'B', text: '<stdlib.h>' },
        { key: 'C', text: '<string.h>' },
        { key: 'D', text: '<ctype.h>' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-15', questionNumber: 15, section: 'A', type: 'mcq', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Type Alias Keyword',
      prompt: 'Which C keyword is used to create an alias name for an existing data type?',
      options: [
        { key: 'A', text: 'alias' },
        { key: 'B', text: 'rename' },
        { key: 'C', text: 'typedef' },
        { key: 'D', text: 'using' },
      ],
      correctAnswer: 'C',
    },

    // --- EASY (Q16–Q22) ---
    {
      id: 'q-a-16', questionNumber: 16, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Dynamic Memory Zero-Initialization',
      prompt: 'Which standard library function allocates a block of memory and initializes all bytes to zero?',
      options: [
        { key: 'A', text: 'malloc()' },
        { key: 'B', text: 'calloc()' },
        { key: 'C', text: 'realloc()' },
        { key: 'D', text: 'free()' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-17', questionNumber: 17, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Dynamic Memory Header',
      prompt: 'Functions malloc(), calloc(), and free() are declared inside which standard header?',
      options: [
        { key: 'A', text: '<stdio.h>' },
        { key: 'B', text: '<memory.h>' },
        { key: 'C', text: '<stdlib.h>' },
        { key: 'D', text: '<alloc.h>' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-18', questionNumber: 18, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Pointer Dereferencing Operator',
      prompt: 'Which operator is used to access the value stored at the memory address held by a pointer variable?',
      options: [
        { key: 'A', text: '& (ampersand)' },
        { key: 'B', text: '-> (arrow)' },
        { key: 'C', text: '* (asterisk)' },
        { key: 'D', text: '% (percent)' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-19', questionNumber: 19, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'File Handling Append Mode',
      prompt: 'Which mode in fopen() opens an existing file for appending without erasing previous contents?',
      options: [
        { key: 'A', text: '"w"' },
        { key: 'B', text: '"r+"' },
        { key: 'C', text: '"a"' },
        { key: 'D', text: '"wb"' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-20', questionNumber: 20, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Structure Member Access via Pointer',
      prompt: 'If ptr is a pointer to a struct containing member roll, which expression accesses roll?',
      options: [
        { key: 'A', text: 'ptr.roll' },
        { key: 'B', text: 'ptr->roll' },
        { key: 'C', text: '*ptr.roll' },
        { key: 'D', text: '&ptr->roll' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-21', questionNumber: 21, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Preprocessor Macro Directive',
      prompt: 'Which directive is used to define a macro constant before compilation begins?',
      options: [
        { key: 'A', text: '#include' },
        { key: 'B', text: '#define' },
        { key: 'C', text: '#typedef' },
        { key: 'D', text: '#const' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-a-22', questionNumber: 22, section: 'A', type: 'mcq', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Switch Statement Constraint',
      prompt: 'Which expression type is NOT allowed as the controlling expression in a C switch statement?',
      options: [
        { key: 'A', text: 'int' },
        { key: 'B', text: 'char' },
        { key: 'C', text: 'enum' },
        { key: 'D', text: 'float' },
      ],
      correctAnswer: 'D',
    },

    // --- INTERMEDIATE (Q23–Q25) ---
    {
      id: 'q-a-23', questionNumber: 23, section: 'A', type: 'mcq', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Storage Class Persistence',
      prompt: 'Which storage class specifier preserves a local variable’s value across multiple function calls?',
      options: [
        { key: 'A', text: 'auto' },
        { key: 'B', text: 'register' },
        { key: 'C', text: 'static' },
        { key: 'D', text: 'volatile' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-24', questionNumber: 24, section: 'A', type: 'mcq', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Memory Layout of Union',
      prompt: 'How is the size of a union determined in C?',
      options: [
        { key: 'A', text: 'Sum of sizes of all members' },
        { key: 'B', text: 'Size of the first member' },
        { key: 'C', text: 'At least the size of its largest member (with alignment padding)' },
        { key: 'D', text: 'Always 8 bytes' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-a-25', questionNumber: 25, section: 'A', type: 'mcq', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Dangling Pointer Prevention',
      prompt: 'What is the recommended practice immediately after calling free(ptr) to prevent a dangling pointer?',
      options: [
        { key: 'A', text: 'Call free(ptr) a second time' },
        { key: 'B', text: 'Set ptr = NULL;' },
        { key: 'C', text: 'Dereference ptr to confirm deletion' },
        { key: 'D', text: 'Increment ptr by 1' },
      ],
      correctAnswer: 'B',
    },
  ];

  const sectionB: AdminQuestion[] = [
    // --- VERY BEGINNER (Q26–Q31) ---
    {
      id: 'q-b-01', questionNumber: 26, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Sum of Two Numbers',
      prompt: 'Write a C program that reads two space-separated integers A and B and prints their sum in the exact format: Sum = <result>',
      sampleInput: '12 8',
      sampleOutput: 'Sum = 20',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-26-1', input: '12 8', expectedOutput: 'Sum = 20', marksWeight: 0.7, isHidden: false },
        { id: 'tc-26-2', input: '0 0', expectedOutput: 'Sum = 0', marksWeight: 0.65, isHidden: true },
        { id: 'tc-26-3', input: '-5 8', expectedOutput: 'Sum = 3', marksWeight: 0.65, isHidden: true },
      ],
    },
    {
      id: 'q-b-02', questionNumber: 27, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Even or Odd',
      prompt: 'Write a C program that reads an integer N and prints "Even" if N is even, otherwise prints "Odd".',
      sampleInput: '14',
      sampleOutput: 'Even',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-27-1', input: '14', expectedOutput: 'Even', marksWeight: 0.7, isHidden: false },
        { id: 'tc-27-2', input: '0', expectedOutput: 'Even', marksWeight: 0.65, isHidden: true },
        { id: 'tc-27-3', input: '-7', expectedOutput: 'Odd', marksWeight: 0.65, isHidden: true },
      ],
    },
    {
      id: 'q-b-03', questionNumber: 28, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Positive, Negative, or Zero',
      prompt: 'Write a C program that reads an integer N and prints "Positive" if N > 0, "Negative" if N < 0, or "Zero" if N == 0.',
      sampleInput: '-8',
      sampleOutput: 'Negative',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-28-1', input: '-8', expectedOutput: 'Negative', marksWeight: 0.7, isHidden: false },
        { id: 'tc-28-2', input: '0', expectedOutput: 'Zero', marksWeight: 0.65, isHidden: true },
        { id: 'tc-28-3', input: '25', expectedOutput: 'Positive', marksWeight: 0.65, isHidden: true },
      ],
    },
    {
      id: 'q-b-04', questionNumber: 29, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Largest of Two Numbers',
      prompt: 'Write a C program that reads two space-separated integers A and B. If one is larger, print "Largest = <value>". If both numbers are equal, print "Both are Equal".',
      sampleInput: '25 40',
      sampleOutput: 'Largest = 40',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-29-1', input: '25 40', expectedOutput: 'Largest = 40', marksWeight: 0.7, isHidden: false },
        { id: 'tc-29-2', input: '10 10', expectedOutput: 'Both are Equal', marksWeight: 0.65, isHidden: true },
        { id: 'tc-29-3', input: '-5 -2', expectedOutput: 'Largest = -2', marksWeight: 0.65, isHidden: true },
      ],
    },
    {
      id: 'q-b-05', questionNumber: 30, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Check Number in Range 1 to 100',
      prompt: 'Write a C program that reads an integer N and prints "Within Range" if 1 <= N <= 100 (inclusive), otherwise prints "Out of Range".',
      sampleInput: '75',
      sampleOutput: 'Within Range',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-30-1', input: '75', expectedOutput: 'Within Range', marksWeight: 0.4, isHidden: false },
        { id: 'tc-30-2', input: '1', expectedOutput: 'Within Range', marksWeight: 0.4, isHidden: true },
        { id: 'tc-30-3', input: '100', expectedOutput: 'Within Range', marksWeight: 0.4, isHidden: true },
        { id: 'tc-30-4', input: '0', expectedOutput: 'Out of Range', marksWeight: 0.4, isHidden: true },
        { id: 'tc-30-5', input: '101', expectedOutput: 'Out of Range', marksWeight: 0.4, isHidden: true },
      ],
    },
    {
      id: 'q-b-06', questionNumber: 31, section: 'B', type: 'programming', difficulty: 'very_beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Sum of First N Natural Numbers',
      prompt: 'Write a C program that reads a positive integer N and prints the sum 1 + 2 + ... + N in the exact format: Sum = <result>',
      sampleInput: '5',
      sampleOutput: 'Sum = 15',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-31-1', input: '5', expectedOutput: 'Sum = 15', marksWeight: 0.5, isHidden: false },
        { id: 'tc-31-2', input: '1', expectedOutput: 'Sum = 1', marksWeight: 0.5, isHidden: true },
        { id: 'tc-31-3', input: '10', expectedOutput: 'Sum = 55', marksWeight: 0.5, isHidden: true },
        { id: 'tc-31-4', input: '20', expectedOutput: 'Sum = 210', marksWeight: 0.5, isHidden: true },
      ],
    },

    // --- EASY (Q32–Q33) ---
    {
      id: 'q-b-07', questionNumber: 32, section: 'B', type: 'programming', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Factorial of a Number',
      prompt: 'Write a C program that reads a non-negative integer N (0 <= N <= 20) and prints its factorial in the exact format: Factorial = <result>',
      sampleInput: '5',
      sampleOutput: 'Factorial = 120',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-32-1', input: '5', expectedOutput: 'Factorial = 120', marksWeight: 0.5, isHidden: false },
        { id: 'tc-32-2', input: '0', expectedOutput: 'Factorial = 1', marksWeight: 0.5, isHidden: true },
        { id: 'tc-32-3', input: '1', expectedOutput: 'Factorial = 1', marksWeight: 0.5, isHidden: true },
        { id: 'tc-32-4', input: '6', expectedOutput: 'Factorial = 720', marksWeight: 0.5, isHidden: true },
      ],
    },
    {
      id: 'q-b-08', questionNumber: 33, section: 'B', type: 'programming', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Multiplication Table',
      prompt: 'Write a C program that reads an integer N and prints its multiplication table from 1 to 10, one line per entry, in the exact format:\nN x i = product',
      sampleInput: '5',
      sampleOutput: buildTableOutput(5),
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-33-1', input: '5', expectedOutput: buildTableOutput(5), marksWeight: 0.5, isHidden: false },
        { id: 'tc-33-2', input: '2', expectedOutput: buildTableOutput(2), marksWeight: 0.5, isHidden: true },
        { id: 'tc-33-3', input: '9', expectedOutput: buildTableOutput(9), marksWeight: 0.5, isHidden: true },
        { id: 'tc-33-4', input: '12', expectedOutput: buildTableOutput(12), marksWeight: 0.5, isHidden: true },
      ],
    },

    // --- INTERMEDIATE (Q34–Q35) ---
    {
      id: 'q-b-09', questionNumber: 34, section: 'B', type: 'programming', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Prime Number Check',
      prompt: 'Write a C program that reads an integer N and prints "Prime Number" if N is prime, otherwise prints "Not Prime". Note: 1 and numbers less than 2 are NOT prime.',
      sampleInput: '13',
      sampleOutput: 'Prime Number',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-34-1', input: '13', expectedOutput: 'Prime Number', marksWeight: 0.4, isHidden: false },
        { id: 'tc-34-2', input: '2', expectedOutput: 'Prime Number', marksWeight: 0.4, isHidden: true },
        { id: 'tc-34-3', input: '9', expectedOutput: 'Not Prime', marksWeight: 0.4, isHidden: true },
        { id: 'tc-34-4', input: '17', expectedOutput: 'Prime Number', marksWeight: 0.4, isHidden: true },
        { id: 'tc-34-5', input: '1', expectedOutput: 'Not Prime', marksWeight: 0.4, isHidden: true },
      ],
    },
    {
      id: 'q-b-10', questionNumber: 35, section: 'B', type: 'programming', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Fibonacci Series Terms',
      prompt: 'Write a C program that reads an integer N (1 <= N <= 30) and prints the first N terms of the Fibonacci series starting with 0 1, separated by single spaces.',
      sampleInput: '6',
      sampleOutput: '0 1 1 2 3 5',
      starterCode: DEFAULT_TEMPLATE,
      testCases: [
        { id: 'tc-35-1', input: '6', expectedOutput: '0 1 1 2 3 5', marksWeight: 0.5, isHidden: false },
        { id: 'tc-35-2', input: '1', expectedOutput: '0', marksWeight: 0.5, isHidden: true },
        { id: 'tc-35-3', input: '2', expectedOutput: '0 1', marksWeight: 0.5, isHidden: true },
        { id: 'tc-35-4', input: '10', expectedOutput: '0 1 1 2 3 5 8 13 21 34', marksWeight: 0.5, isHidden: true },
      ],
    },
  ];

  const sectionC: AdminQuestion[] = [
    // --- BEGINNER (Q36–Q41) ---
    {
      id: 'q-c-01', questionNumber: 36, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Arithmetic Precedence',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    printf("%d", 5 + 3 * 2);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '16' },
        { key: 'B', text: '11' },
        { key: 'C', text: '13' },
        { key: 'D', text: '10' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-c-02', questionNumber: 37, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Post-Increment Assignment',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    int a = 10;\n    int b = a++;\n    printf("%d %d", a, b);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '10 10' },
        { key: 'B', text: '10 11' },
        { key: 'C', text: '11 10' },
        { key: 'D', text: '11 11' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-c-03', questionNumber: 38, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Accumulator Loop',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    int s = 0;\n    for (int i = 1; i <= 4; i++)\n        s += i;\n    printf("%d", s);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '6' },
        { key: 'B', text: '10' },
        { key: 'C', text: '15' },
        { key: 'D', text: '4' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-c-04', questionNumber: 39, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Integer vs Floating Division',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    printf("%d %.1f", 7 / 2, 7.0 / 2);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '3 3.5' },
        { key: 'B', text: '3.5 3.5' },
        { key: 'C', text: '3 3.0' },
        { key: 'D', text: '4 3.5' },
      ],
      correctAnswer: 'A',
    },
    {
      id: 'q-c-05', questionNumber: 40, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Conditional Ternary Expression',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    int x = 8, y = 12;\n    printf("%d", (x > y) ? x : y * 2);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '8' },
        { key: 'B', text: '12' },
        { key: 'C', text: '16' },
        { key: 'D', text: '24' },
      ],
      correctAnswer: 'D',
    },
    {
      id: 'q-c-06', questionNumber: 41, section: 'C', type: 'predict_output', difficulty: 'beginner', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Character Array Offset',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    char str[] = "JIT2026";\n    printf("%s", str + 3);\n    return 0;\n}`,
      options: [
        { key: 'A', text: 'JIT' },
        { key: 'B', text: 'T2026' },
        { key: 'C', text: '2026' },
        { key: 'D', text: '026' },
      ],
      correctAnswer: 'C',
    },

    // --- EASY (Q42–Q43) ---
    {
      id: 'q-c-07', questionNumber: 42, section: 'C', type: 'predict_output', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Switch Fall-Through Behavior',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    int n = 2;\n    switch (n) {\n        case 1: printf("A");\n        case 2: printf("B");\n        case 3: printf("C"); break;\n        default: printf("D");\n    }\n    return 0;\n}`,
      options: [
        { key: 'A', text: 'B' },
        { key: 'B', text: 'BC' },
        { key: 'C', text: 'BCD' },
        { key: 'D', text: 'ABC' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-c-08', questionNumber: 43, section: 'C', type: 'predict_output', difficulty: 'easy', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Continue Statement Filtering',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint main() {\n    for (int i = 1; i <= 5; i++) {\n        if (i % 2 == 0) continue;\n        printf("%d ", i);\n    }\n    return 0;\n}`,
      options: [
        { key: 'A', text: '2 4 ' },
        { key: 'B', text: '1 2 3 4 5 ' },
        { key: 'C', text: '1 3 5 ' },
        { key: 'D', text: '1 ' },
      ],
      correctAnswer: 'C',
    },

    // --- INTERMEDIATE (Q44–Q45) ---
    {
      id: 'q-c-09', questionNumber: 44, section: 'C', type: 'predict_output', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Static Variable Lifetime',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint counter() {\n    static int c = 0;\n    return ++c;\n}\nint main() {\n    int a = counter();\n    int b = counter();\n    int c = counter();\n    printf("%d %d %d", a, b, c);\n    return 0;\n}`,
      options: [
        { key: 'A', text: '1 1 1' },
        { key: 'B', text: '0 1 2' },
        { key: 'C', text: '1 2 3' },
        { key: 'D', text: '3 3 3' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-c-10', questionNumber: 45, section: 'C', type: 'predict_output', difficulty: 'intermediate', marks: 2, published: true, createdAt: now, updatedAt: now,
      title: 'Recursive Summation',
      prompt: 'Choose the exact output of the following C program.',
      codeSnippet: `#include <stdio.h>\nint rec(int n) {\n    if (n <= 1) return n;\n    return n + rec(n - 1);\n}\nint main() {\n    printf("%d", rec(5));\n    return 0;\n}`,
      options: [
        { key: 'A', text: '5' },
        { key: 'B', text: '10' },
        { key: 'C', text: '15' },
        { key: 'D', text: '120' },
      ],
      correctAnswer: 'C',
    },
  ];

  return [...sectionA, ...sectionB, ...sectionC, ...createAdditionalSectionCQuestions(now)];
}

/**
 * Additional Section C – Output Prediction questions (Q46–Q50, 2 marks each = 10 marks).
 * Published and active in the official 50-question / 100-mark examination:
 * - Section A (Q1–Q25): 25 × 2 = 50 marks
 * - Section B (Q26–Q35): 10 × 2 = 20 marks
 * - Section C (Q36–Q50): 15 × 2 = 30 marks
 *
 * Verified C11 outputs (compiled with gcc -std=c11):
 * - Q46: `5 6` -> Option C
 * - Q47: `10 / 3 + 10 % 3` = `3 + 1` = `4` -> Option A
 * - Q48: `5 3 1 ` -> Option C
 * - Q49: `Yes` -> Option B
 * - Q50: `10 + 30` = `40` -> Option D
 */
export function createAdditionalSectionCQuestions(timestamp?: string): AdminQuestion[] {
  const now = timestamp || ts();
  return [
    {
      id: 'q-c-11',
      questionNumber: 46,
      section: 'C',
      type: 'predict_output',
      difficulty: 'beginner',
      marks: 2,
      published: true,
      pendingApproval: false,
      createdAt: now,
      updatedAt: now,
      title: 'Post-Increment in Sequential printf',
      prompt: 'What will be the output?',
      codeSnippet: `#include <stdio.h>
int main() {
    int x = 5;
    printf("%d ", x++);
    printf("%d", x);
    return 0;
}`,
      options: [
        { key: 'A', text: '5 5' },
        { key: 'B', text: '6 6' },
        { key: 'C', text: '5 6' },
        { key: 'D', text: '6 5' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-c-12',
      questionNumber: 47,
      section: 'C',
      type: 'predict_output',
      difficulty: 'beginner',
      marks: 2,
      published: true,
      pendingApproval: false,
      createdAt: now,
      updatedAt: now,
      title: 'Integer Division and Modulo Sum',
      prompt: 'What will be the output?',
      codeSnippet: `#include <stdio.h>
int main() {
    int a = 10, b = 3;
    printf("%d", a / b + a % b);
    return 0;
}`,
      options: [
        { key: 'A', text: '4' },
        { key: 'B', text: '5' },
        { key: 'C', text: '6' },
        { key: 'D', text: '3' },
      ],
      correctAnswer: 'A',
    },
    {
      id: 'q-c-13',
      questionNumber: 48,
      section: 'C',
      type: 'predict_output',
      difficulty: 'beginner',
      marks: 2,
      published: true,
      pendingApproval: false,
      createdAt: now,
      updatedAt: now,
      title: 'Decrementing For Loop Step 2',
      prompt: 'What will be the output?',
      codeSnippet: `#include <stdio.h>
int main() {
    int i;
    for (i = 5; i >= 1; i -= 2) {
        printf("%d ", i);
    }
    return 0;
}`,
      options: [
        { key: 'A', text: '5 4 3 2 1' },
        { key: 'B', text: '1 3 5' },
        { key: 'C', text: '5 3 1' },
        { key: 'D', text: '5 3 2' },
      ],
      correctAnswer: 'C',
    },
    {
      id: 'q-c-14',
      questionNumber: 49,
      section: 'C',
      type: 'predict_output',
      difficulty: 'beginner',
      marks: 2,
      published: true,
      pendingApproval: false,
      createdAt: now,
      updatedAt: now,
      title: 'Logical AND Conditional Branch',
      prompt: 'What will be the output?',
      codeSnippet: `#include <stdio.h>
int main() {
    int a = 4;
    int b = 2;

    if (a > 3 && b < 5)
        printf("Yes");
    else
        printf("No");

    return 0;
}`,
      options: [
        { key: 'A', text: 'No' },
        { key: 'B', text: 'Yes' },
        { key: 'C', text: '4' },
        { key: 'D', text: 'No output' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-c-15',
      questionNumber: 50,
      section: 'C',
      type: 'predict_output',
      difficulty: 'easy',
      marks: 2,
      published: true,
      pendingApproval: false,
      createdAt: now,
      updatedAt: now,
      title: 'Sum of Even-Indexed Array Elements',
      prompt: 'What will be the output?',
      codeSnippet: `#include <stdio.h>
int main() {
    int a[] = {10, 20, 30, 40};
    int sum = 0;

    for (int i = 0; i < 4; i += 2) {
        sum += a[i];
    }

    printf("%d", sum);
    return 0;
}`,
      options: [
        { key: 'A', text: '60' },
        { key: 'B', text: '100' },
        { key: 'C', text: '70' },
        { key: 'D', text: '40' },
      ],
      correctAnswer: 'D',
    },
  ];
}

