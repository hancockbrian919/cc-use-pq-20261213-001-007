import {
  writeFileSync,
  readFileSync,
  renameSync,
  existsSync,
} from "node:fs";
import { Book } from "./book.js";
export function openDesk(floor, file) {
  const records = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : [];
  return new Book(floor, records, (event) => {
    const updated = records.concat(event);
    writeFileSync(file + ".next", JSON.stringify(updated), {
      flush: true,
    });
    renameSync(file + ".next", file);
    records.push(event);
  });
}
