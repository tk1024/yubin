import { getAddress } from "../lite";
import { servePostal } from "./worker";

servePostal(getAddress);
