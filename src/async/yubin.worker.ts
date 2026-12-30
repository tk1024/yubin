import { getAddress } from "../index";
import { servePostal } from "./worker";

servePostal(getAddress);
