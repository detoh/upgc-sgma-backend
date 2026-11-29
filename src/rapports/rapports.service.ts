import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as ExcelJS from 'exceljs';
@Injectable()
export class RapportsService {
  constructor(private prisma: PrismaService) {}

  private buildWhere(organisationId: bigint | null, extraWhere: any = {}) {
    if (organisationId === null) return extraWhere;
    return { organisationId, ...extraWhere };

  }

  async getRapportFinancierAnnuel(organisationId: bigint | null, annee: number) {
    const dateDebut = new Date(`${annee}-01-01`);
    const dateFin = new Date(`${annee}-12-31`);
    const whereDate = { gte: dateDebut, lte: dateFin };

    const cotisations = await this.prisma.cotisation.findMany({
      where: { ...this.buildWhere(organisationId), datePaiement: whereDate },
      include: { typeCotisation: true, membre: { select: { id: true, matricule: true, nom: true, prenom: true } } },
    });

    const totalCotisationsPayees = cotisations.filter(c => c.statut === 'PAYEE').reduce((sum, c) => sum + Number(c.montant), 0);
    const totalCotisationsEnAttente = cotisations.filter(c => c.statut === 'EN_ATTENTE' || c.statut === 'EN_RETARD').reduce((sum, c) => sum + Number(c.montant), 0);

    const prestations = await this.prisma.prestation.findMany({
      where: { ...this.buildWhere(organisationId), dateEvenement: whereDate },
    });
    const totalPrestationsPayees = prestations.filter(p => p.statut === 'PAYEE').reduce((sum, p) => sum + Number(p.montant), 0);
    const totalPrestationsEnAttente = prestations.filter(p => p.statut === 'EN_ATTENTE' || p.statut === 'VALIDEE').reduce((sum, p) => sum + Number(p.montant), 0);

    const dons = await this.prisma.don.findMany({
      where: { ...this.buildWhere(organisationId), dateDon: whereDate },
    });
    const totalDons = dons.reduce((sum, d) => sum + Number(d.montant), 0);

    const totalMembres = await this.prisma.membre.count({ where: { ...this.buildWhere(organisationId), statut: 'ACTIF' } });
    const nouveauxMembres = await this.prisma.membre.count({ where: { ...this.buildWhere(organisationId), dateAdhesion: whereDate } });

    return {
      annee,
      resume: {
        totalRecettes: totalCotisationsPayees + totalDons,
        totalDepenses: totalPrestationsPayees,
        solde: (totalCotisationsPayees + totalDons) - totalPrestationsPayees,
      },
      cotisations: {
        totalPayees: totalCotisationsPayees,
        totalEnAttente: totalCotisationsEnAttente,
        nombre: cotisations.length,
        nombrePayees: cotisations.filter(c => c.statut === 'PAYEE').length,
      },
      prestations: {
        totalPayees: totalPrestationsPayees,
        totalEnAttente: totalPrestationsEnAttente,
        nombre: prestations.length,
        nombrePayees: prestations.filter(p => p.statut === 'PAYEE').length,
      },
      dons: { total: totalDons, nombre: dons.length },
      membres: { totalActifs: totalMembres, nouveaux: nouveauxMembres },
    };
  }

  async getRapportCotisations(organisationId: bigint | null, dateDebut: string, dateFin: string) {
    const cotisations = await this.prisma.cotisation.findMany({
      where: { ...this.buildWhere(organisationId), datePaiement: { gte: new Date(dateDebut), lte: new Date(dateFin) } },
      include: { membre: { select: { id: true, matricule: true, nom: true, prenom: true } }, typeCotisation: true },
      orderBy: { datePaiement: 'desc' },
    });

    const parStatut = {
      PAYEE: cotisations.filter(c => c.statut === 'PAYEE'),
      EN_ATTENTE: cotisations.filter(c => c.statut === 'EN_ATTENTE'),
      EN_RETARD: cotisations.filter(c => c.statut === 'EN_RETARD'),
      ANNULEE: cotisations.filter(c => c.statut === 'ANNULEE'),
    };

    const parModePaiement = cotisations.reduce((acc: any, c) => {
      if (c.modePaiement) acc[c.modePaiement] = (acc[c.modePaiement] || 0) + Number(c.montant);
      return acc;
    }, {});

    return {
      periode: { dateDebut, dateFin },
      total: cotisations.length,
      totalMontant: cotisations.reduce((sum, c) => sum + Number(c.montant), 0),
      parStatut: {
        PAYEE: { nombre: parStatut.PAYEE.length, montant: parStatut.PAYEE.reduce((sum, c) => sum + Number(c.montant), 0) },
        EN_ATTENTE: { nombre: parStatut.EN_ATTENTE.length, montant: parStatut.EN_ATTENTE.reduce((sum, c) => sum + Number(c.montant), 0) },
        EN_RETARD: { nombre: parStatut.EN_RETARD.length, montant: parStatut.EN_RETARD.reduce((sum, c) => sum + Number(c.montant), 0) },
      },
      parModePaiement,
      details: cotisations,
    };
  }

  async getRapportPrestations(organisationId: bigint | null, dateDebut: string, dateFin: string) {
    const prestations = await this.prisma.prestation.findMany({
      where: { ...this.buildWhere(organisationId), dateEvenement: { gte: new Date(dateDebut), lte: new Date(dateFin) } },
      include: { membre: { select: { id: true, matricule: true, nom: true, prenom: true } } },
      orderBy: { dateEvenement: 'desc' },
    });

    const parType = prestations.reduce((acc: any, p) => {
      if (!acc[p.typePrestation]) acc[p.typePrestation] = { nombre: 0, montant: 0 };
      acc[p.typePrestation].nombre++;
      acc[p.typePrestation].montant += Number(p.montant);
      return acc;
    }, {});

    return {
      periode: { dateDebut, dateFin },
      total: prestations.length,
      totalMontant: prestations.reduce((sum, p) => sum + Number(p.montant), 0),
      parType,
      parStatut: {
        EN_ATTENTE: prestations.filter(p => p.statut === 'EN_ATTENTE').length,
        VALIDEE: prestations.filter(p => p.statut === 'VALIDEE').length,
        REJETEE: prestations.filter(p => p.statut === 'REJETEE').length,
        PAYEE: prestations.filter(p => p.statut === 'PAYEE').length,
      },
      details: prestations,
    };
  }

  async getRapportDons(organisationId: bigint | null, dateDebut: string, dateFin: string) {
    const dons = await this.prisma.don.findMany({
      where: { ...this.buildWhere(organisationId), dateDon: { gte: new Date(dateDebut), lte: new Date(dateFin) } },
      include: { utilisateur: { select: { id: true, nom: true, prenom: true } } },
      orderBy: { dateDon: 'desc' },
    });

    return {
      periode: { dateDebut, dateFin },
      total: dons.length,
      totalMontant: dons.reduce((sum, d) => sum + Number(d.montant), 0),
      details: dons,
    };
  }

  async getRapportGeneralAG(organisationId: bigint | null, annee: number) {
    const rapportFinancier = await this.getRapportFinancierAnnuel(organisationId, annee);
    const parametres = await this.prisma.parametre.findFirst({ where: this.buildWhere(organisationId) });
    const activites = await this.prisma.activite.findMany({
      where: { ...this.buildWhere(organisationId), date: { gte: new Date(`${annee}-01-01`), lte: new Date(`${annee}-12-31`) } },
      orderBy: { date: 'asc' },
    });

    return {
      annee,
      mutuelle: { nom: parametres?.nomMutuelle || 'Mutuelle', devise: parametres?.devise || 'XOF' },
      rapportFinancier,
      activites,
      dateGeneration: new Date().toISOString(),
    };
  }

  async getEtatPaiements(organisationId: bigint | null, annee: number) {
    const membres = await this.prisma.membre.findMany({
      where: { ...this.buildWhere(organisationId), statut: 'ACTIF' },
      orderBy: { nom: 'asc' },
      include: {
        cotisations: {
          where: {
            OR: [
              { periode: { startsWith: `${annee - 1}` } },
              { periode: { startsWith: `${annee}` } },
              { periode: { startsWith: `${annee + 1}` } },
            ],
          },
        },
      },
    });

    const parametres = await this.prisma.parametre.findFirst({ where: this.buildWhere(organisationId) });
    const getTrimestre = (mois: number): number => Math.ceil(mois / 3);
    const estEnCarence = (dateAdhesion: Date, dateReference: Date): boolean => {
      const joursGrace = parametres?.joursGrace ?? 90;
      const diffDays = (dateReference.getTime() - dateAdhesion.getTime()) / (1000 * 60 * 60 * 24);
      return diffDays < joursGrace;
    };

    const dateReference = new Date();
    const etats = membres.map((membre, index) => {
      const paiements: Record<string, number> = {};
      membre.cotisations.forEach((cot) => {
        if (cot.statut === 'PAYEE' && cot.datePaiement) {
          const [anneePeriode, mois] = cot.periode.split('-').map(Number);
          const key = `${anneePeriode}-T${getTrimestre(mois)}`;
          paiements[key] = (paiements[key] || 0) + Number(cot.montant);
        }
      });

      let etat = 'Oui';
      if (estEnCarence(new Date(membre.dateAdhesion), dateReference)) {
        etat = 'Carence';
      } else if (Object.keys(paiements).filter(k => k.startsWith(`${annee}`)).length === 0) {
        etat = 'Non';
      }

      return { numero: index + 1, nom: membre.nom, prenoms: membre.prenom, matricule: membre.matricule, dateAdhesion: membre.dateAdhesion, paiements, etat };
    });

    const totaux: Record<string, number> = {};
    etats.forEach((e) => Object.entries(e.paiements).forEach(([key, montant]) => { totaux[key] = (totaux[key] || 0) + montant; }));

    return {
      annee,
      mutuelle: { nom: parametres?.nomMutuelle || 'Mutuelle', logoUrl: parametres?.logoUrl || '', adresse: parametres?.adresse || '', telephone: parametres?.telephone || '', email: parametres?.email || '', devise: parametres?.devise || 'XOF' },
      membres: etats,
      totaux,
      dateGeneration: new Date().toISOString(),
      nombreTotalMembres: membres.length,
      nombreAJour: etats.filter((e) => e.etat === 'Oui').length,
      nombreNonAJour: etats.filter((e) => e.etat === 'Non').length,
      nombreEnCarence: etats.filter((e) => e.etat === 'Carence').length,
      montantTotal: Object.values(totaux).reduce((sum, m) => sum + m, 
0),
    };
  }

  async getEtatPaiementsExcel(organisationId: bigint | null, annee: number): Promise<Buffer> {
    const data: any = await this.getEtatPaiements(organisationId, annee);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = data?.mutuelle?.nom || 'SGMA';
    workbook.created = new Date();

    const ws = workbook.addWorksheet(`Etat paiements ${annee}`);

    const years = [annee - 1, annee, annee + 1];
    const trimestres: string[] = [];
    years.forEach((y) => {
      for (let t = 1; t <= 4; t++) trimestres.push(`${y}-T${t}`);
    });

    const NB_COLS = 4 + trimestres.length + 1; // 17 colonnes

    // Largeurs
    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 22;
    ws.getColumn(3).width = 34;
    ws.getColumn(4).width = 12;
    for (let c = 5; c <= 4 + trimestres.length; c++) ws.getColumn(c).width = 10;
    ws.getColumn(NB_COLS).width = 10;

    const borderThin = {
      top: { style: 'thin' as const },
      left: { style: 'thin' as const },
      bottom: { style: 'thin' as const },
      right: { style: 'thin' as const },
    };

    // ---- Ligne 1 : TITRE (fusionnée sur toute la largeur) ----
    ws.mergeCells(1, 1, 1, NB_COLS);
    const cTitre = ws.getCell(1, 1);
    cTitre.value = 'ÉTAT DES PAIEMENTS DES COTISATIONS';
    cTitre.font = { bold: true, size: 14 };
    cTitre.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 24;

    // ---- Ligne 2 : sous-titre (fusionnée) ----
    ws.mergeCells(2, 1, 2, NB_COLS);
    const cSous = ws.getCell(2, 1);
    cSous.value = `${data?.mutuelle?.nom ?? ''} — Récapitulatif par trimestre — Année ${annee} — Généré le ${new Date(
      data?.dateGeneration ?? Date.now(),
    ).toLocaleDateString('fr-FR')}`;
    cSous.font = { size: 10, italic: true, color: { argb: 'FF6B7280' } };
    cSous.alignment = { horizontal: 'center' };

    // ---- Ligne 3 : STATISTIQUES (4 blocs fusionnés, au-dessus du tableau) ----
    const stats: Array<[number, number, string, string]> = [
      [1, 4, `Total membres : ${data?.nombreTotalMembres ?? 0}`, 'FFDBEAFE'],
      [5, 8, `À jour (Oui) : ${data?.nombreAJour ?? 0}`, 'FFDCFCE7'],
      [9, 12, `Non à jour : ${data?.nombreNonAJour ?? 0}`, 'FFFEE2E2'],
      [13, NB_COLS, `En carence : ${data?.nombreEnCarence ?? 0}`, 'FFFEF9C3'],
    ];
    stats.forEach(([from, to, texte, fill]) => {
      ws.mergeCells(3, from, 3, to);
      const cell = ws.getCell(3, from);
      cell.value = texte;
      cell.font = { bold: true, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
      cell.alignment = { horizontal: 'center' };
      cell.border = borderThin;
    });

    // ---- Ligne 4 : vide ----

    // ---- Lignes 5-6 : EN-TÊTES (intacts : N°, NOM, PRENOMS, DATE AD, années, T1-T4, État) ----
    const headerFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF1D4ED8' } };
    const headerFont = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };

    const fixedHeaders: Array<[string, number]> = [
      ['N°', 1],
      ['NOM', 2],
      ['PRENOMS', 3],
      ['DATE AD', 4],
    ];
    fixedHeaders.forEach(([label, col]) => {
      ws.mergeCells(5, col, 6, col);
      const cell = ws.getCell(5, col);
      cell.value = label;
      cell.fill = headerFill;
      cell.font = headerFont;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = borderThin;
    });

    years.forEach((y, idx) => {
      const startCol = 5 + idx * 4;
      ws.mergeCells(5, startCol, 5, startCol + 3);
      const cellYear = ws.getCell(5, startCol);
      cellYear.value = y;
      cellYear.fill = headerFill;
      cellYear.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cellYear.alignment = { horizontal: 'center', vertical: 'middle' };
      cellYear.border = borderThin;
      for (let t = 1; t <= 4; t++) {
        const c = ws.getCell(6, startCol + t - 1);
        c.value = `T${t}`;
        c.fill = headerFill;
        c.font = headerFont;
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.border = borderThin;
      }
    });

    ws.mergeCells(5, NB_COLS, 6, NB_COLS);
    const cEtatHead = ws.getCell(5, NB_COLS);
    cEtatHead.value = 'État';
    cEtatHead.fill = headerFill;
    cEtatHead.font = headerFont;
    cEtatHead.alignment = { horizontal: 'center', vertical: 'middle' };
    cEtatHead.border = borderThin;

    // ---- Ligne 7+ : MEMBRES ----
    let rowIdx = 7;
    (data?.membres ?? []).forEach((m: any) => {
      const row = ws.getRow(rowIdx);
      row.getCell(1).value = m.numero;
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).value = m.nom;
      row.getCell(3).value = m.prenoms;
      row.getCell(4).value = m.dateAdhesion ? new Date(m.dateAdhesion).toLocaleDateString('fr-FR') : '';
      row.getCell(4).alignment = { horizontal: 'center' };

      trimestres.forEach((key, i) => {
        const montant = m.paiements?.[key];
        const cell = row.getCell(5 + i);
        cell.value = montant ? Number(montant) : null;
        cell.numFmt = '#,##0';
        cell.font = { color: { argb: 'FF1D4ED8' }, bold: !!montant };
        cell.alignment = { horizontal: 'center' };
      });

      const etatCell = row.getCell(NB_COLS);
      etatCell.value = m.etat;
      etatCell.alignment = { horizontal: 'center' };
      if (m.etat === 'Oui') {
        etatCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        etatCell.font = { bold: true, color: { argb: 'FF166534' } };
      } else if (m.etat === 'Non') {
        etatCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        etatCell.font = { bold: true, color: { argb: 'FF991B1B' } };
      } else {
        etatCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
        etatCell.font = { bold: true, color: { argb: 'FF854D0E' } };
      }

      for (let c = 1; c <= NB_COLS; c++) row.getCell(c).border = borderThin;
      rowIdx++;
    });

    // ---- Dernière ligne : TOTAUX ----
    const totalRow = ws.getRow(rowIdx);
    ws.mergeCells(rowIdx, 1, rowIdx, 4);
    totalRow.getCell(1).value = 'TOTAUX';
    totalRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
    trimestres.forEach((key, i) => {
      const total = data?.totaux?.[key];
      const cell = totalRow.getCell(5 + i);
      cell.value = total ? Number(total) : null;
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'center' };
    });
    const cTotalGeneral = totalRow.getCell(NB_COLS);
    cTotalGeneral.value = Number(data?.montantTotal ?? 0);
    cTotalGeneral.numFmt = '#,##0';
    cTotalGeneral.alignment = { horizontal: 'center' };
    for (let c = 1; c <= NB_COLS; c++) {
      const cell = totalRow.getCell(c);
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
      cell.border = borderThin;
    }

    // Fige les en-têtes sous la ligne 6
    ws.views = [{ state: 'frozen', ySplit: 6 }];

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
  
}